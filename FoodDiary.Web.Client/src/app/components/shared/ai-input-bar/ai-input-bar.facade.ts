import { DestroyRef, inject, Injectable, signal, type WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import type { Observable, Subscription } from 'rxjs';

import { AI_CONSENT_ERROR_KEY, isAiConsentRequiredError } from '../../../shared/lib/ai-consent-error.utils';
import { AiFoodFacade } from '../../../shared/lib/ai-food.facade';
import { reconcileAiNutrition } from '../../../shared/lib/ai-photo-edit.utils';
import { getAiLimitErrorKey } from '../../../shared/lib/ai-quota-error.utils';
import { getNumberProperty } from '../../../shared/lib/unknown-value.utils';
import type { FoodClarification, FoodNutritionResponse, FoodVisionItem, FoodVisionResponse } from '../../../shared/models/ai.data';
import type { FoodRecognitionId, ImageAssetId } from '../../../shared/models/semantics/entity-id';
import type { AiMealClock, AiRecognitionSource } from './ai-input-bar.types';

type TextSubmission = { query: string; source: AiRecognitionSource; clock?: AiMealClock };

const TEXT_ERRORS = {
    premium: 'AI_INPUT_BAR.TEXT_ERROR_PREMIUM',
    quota: 'AI_INPUT_BAR.TEXT_ERROR_QUOTA',
    analysis: 'AI_INPUT_BAR.TEXT_ERROR_GENERIC',
    nutrition: 'AI_INPUT_BAR.TEXT_NUTRITION_ERROR',
};
const PHOTO_ERRORS = {
    premium: 'MEAL_MANAGE.PHOTO_AI_DIALOG.ERROR_PREMIUM',
    quota: 'MEAL_MANAGE.PHOTO_AI_DIALOG.ERROR_QUOTA',
    analysis: 'MEAL_MANAGE.PHOTO_AI_DIALOG.ERROR_GENERIC',
    nutrition: 'MEAL_MANAGE.PHOTO_AI_DIALOG.NUTRITION_ERROR',
};

@Injectable()
export class AiInputBarFacade {
    private readonly aiFoodFacade = inject(AiFoodFacade);
    private readonly destroyRef = inject(DestroyRef);
    private readonly toasts = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly analysisSubscriptions = new Map<AiInputBarChannelState, Subscription>();
    private readonly nutritionSubscriptions = new Map<AiInputBarChannelState, Subscription>();
    private pendingText: TextSubmission | null = null;

    public readonly text = createChannelState(TEXT_ERRORS);
    public readonly photo = createChannelState(PHOTO_ERRORS);
    public readonly textSubmission = signal<TextSubmission | null>(null);

    public analyzeText(text: string, source: AiRecognitionSource = 'Text', clock?: AiMealClock): void {
        this.pendingText = { query: text, source, clock };
        if (this.text.results().length === 0) {
            this.textSubmission.set(this.pendingText);
        }
        this.runAnalysis(this.text, this.aiFoodFacade.parseFoodText({ text }));
    }

    public analyzePhoto(assetId: ImageAssetId, description: string | null = null): void {
        this.runAnalysis(
            this.photo,
            this.aiFoodFacade.analyzeFoodImage({ imageAssetId: assetId, ...(description === null ? {} : { description }) }),
        );
    }

    public resumePhoto(id: FoodRecognitionId): void {
        this.runAnalysis(this.photo, this.aiFoodFacade.resumeRecognition(id));
    }

    public clear(state: AiInputBarChannelState): void {
        this.analysisSubscriptions.get(state)?.unsubscribe();
        this.nutritionSubscriptions.get(state)?.unsubscribe();
        if (state === this.text) {
            this.pendingText = null;
            this.textSubmission.set(null);
        }
        state.analyzing.set(false);
        state.results.set([]);
        state.clarifications.set([]);
        state.sourceNotes.set(null);
        state.operationId.set(null);
        state.recognizedAtUtc.set(null);
        state.nutritionLoading.set(false);
        state.nutrition.set(null);
        state.errorKey.set(null);
        state.nutritionErrorKey.set(null);
    }

    public setEditResult(state: AiInputBarChannelState, items: FoodVisionItem[], nutrition: FoodNutritionResponse | null): void {
        this.nutritionSubscriptions.get(state)?.unsubscribe();
        state.results.set(items);
        state.nutritionLoading.set(false);
        state.nutrition.set(null);
        state.errorKey.set(null);
        state.nutritionErrorKey.set(null);
        if (items.length === 0) {
            state.errorKey.set('AI_INPUT_BAR.EMPTY_ITEMS_ERROR');
        } else if (nutrition !== null) {
            this.applyNutrition(state, nutrition);
        } else {
            this.runNutrition(state, items);
        }
    }

    public retryNutrition(state: AiInputBarChannelState): void {
        if (!state.analyzing() && !state.nutritionLoading() && state.results().length > 0 && state.nutritionErrorKey() !== null) {
            this.runNutrition(state, state.results());
        }
    }

    private runAnalysis(state: AiInputBarChannelState, request$: Observable<FoodVisionResponse>): void {
        this.analysisSubscriptions.get(state)?.unsubscribe();
        this.nutritionSubscriptions.get(state)?.unsubscribe();
        state.nutritionLoading.set(false);
        state.analyzing.set(true);
        state.errorKey.set(null);
        const subscription = request$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: response => {
                state.analyzing.set(false);
                this.acceptAnalysis(state, response);
            },
            error: (error: unknown) => {
                state.analyzing.set(false);
                state.errorKey.set(this.errorKey(state, error, state.errors.analysis));
            },
        });
        this.analysisSubscriptions.set(state, subscription);
    }

    private acceptAnalysis(state: AiInputBarChannelState, response: FoodVisionResponse): void {
        const saved = response.recognition;
        const replacing = state.results().length > 0 || state.nutrition() !== null;
        if (response.items.length === 0) {
            if (!replacing) {
                this.replaceResult(state, response);
            }
            state.errorKey.set('AI_RECOGNITION.NO_FOOD');
            return;
        }
        // A new analysis only replaces a reviewed result once both steps succeed.
        if (!replacing) {
            this.replaceResult(state, response);
        }
        const replacement = replacing ? response : undefined;
        if (saved === undefined) {
            this.runNutrition(state, response.items, replacement);
        } else if (saved.errorCode !== null) {
            this.failNutrition(state, saved.errorCode, replacement);
        } else {
            this.applyNutrition(state, saved.nutrition, replacement);
        }
    }

    private replaceResult(state: AiInputBarChannelState, response: FoodVisionResponse): void {
        if (state === this.text) {
            this.textSubmission.set(this.pendingText);
        }
        state.results.set(response.items);
        state.clarifications.set(response.clarifications ?? []);
        state.sourceNotes.set(response.notes ?? null);
        state.operationId.set(response.recognition?.id ?? crypto.randomUUID());
        state.recognizedAtUtc.set(response.recognition?.recognizedAtUtc ?? new Date().toISOString());
        state.nutrition.set(null);
        state.nutritionErrorKey.set(null);
    }

    private runNutrition(state: AiInputBarChannelState, items: FoodVisionItem[], replacement?: FoodVisionResponse): void {
        this.nutritionSubscriptions.get(state)?.unsubscribe();
        state.nutritionLoading.set(true);
        state.errorKey.set(null);
        if (replacement === undefined) {
            state.nutritionErrorKey.set(null);
        }
        const subscription = this.aiFoodFacade
            .calculateNutrition({ items })
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: nutrition => {
                    state.nutritionLoading.set(false);
                    this.applyNutrition(state, nutrition, replacement);
                },
                error: (error: unknown) => {
                    state.nutritionLoading.set(false);
                    this.failNutrition(state, error, replacement);
                },
            });
        this.nutritionSubscriptions.set(state, subscription);
    }

    private applyNutrition(state: AiInputBarChannelState, nutrition: FoodNutritionResponse | null, replacement?: FoodVisionResponse): void {
        const validated = reconcileAiNutrition(replacement?.items ?? state.results(), nutrition);
        if (validated === null) {
            this.failNutrition(state, null, replacement);
            return;
        }
        if (replacement !== undefined) {
            this.replaceResult(state, replacement);
        }
        state.nutrition.set(validated);
    }

    private failNutrition(state: AiInputBarChannelState, error: unknown, replacement?: FoodVisionResponse): void {
        const target = replacement === undefined ? state.nutritionErrorKey : state.errorKey;
        target.set(this.errorKey(state, error, state.errors.nutrition));
    }

    private errorKey(state: AiInputBarChannelState, error: unknown, fallback: string): string {
        const limitKey = getAiLimitErrorKey(error, state.errors.quota);
        if (limitKey !== undefined) {
            this.toasts.open(this.translate.instant(limitKey), { appearance: 'warning', key: 'ai-recognition-limit' });
            return limitKey;
        }
        if (isAiConsentRequiredError(error)) {
            return AI_CONSENT_ERROR_KEY;
        }
        return getNumberProperty(error, 'status') === HTTP_STATUS.Forbidden ? state.errors.premium : fallback;
    }
}

export type AiInputBarChannelState = {
    errors: typeof TEXT_ERRORS;
    analyzing: WritableSignal<boolean>;
    results: WritableSignal<FoodVisionItem[]>;
    clarifications: WritableSignal<FoodClarification[]>;
    sourceNotes: WritableSignal<string | null>;
    operationId: WritableSignal<string | null>;
    recognizedAtUtc: WritableSignal<string | null>;
    nutritionLoading: WritableSignal<boolean>;
    nutrition: WritableSignal<FoodNutritionResponse | null>;
    errorKey: WritableSignal<string | null>;
    nutritionErrorKey: WritableSignal<string | null>;
};

function createChannelState(errors: typeof TEXT_ERRORS): AiInputBarChannelState {
    return {
        errors,
        analyzing: signal(false),
        results: signal([]),
        clarifications: signal([]),
        sourceNotes: signal(null),
        operationId: signal(null),
        recognizedAtUtc: signal(null),
        nutritionLoading: signal(false),
        nutrition: signal(null),
        errorKey: signal(null),
        nutritionErrorKey: signal(null),
    };
}
