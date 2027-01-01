import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiSegmentedToggleComponent } from 'fd-ui-kit';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { alignAiPhotoNutrition, reconcileAiNutrition, resolveAiPhotoUnitKey } from '../../../../shared/lib/ai-photo-edit.utils';
import { AiPhotoEditor, hasReliableLocation } from '../../../../shared/lib/ai-photo-editor';
import { formatDateInputValue, formatTimeInputValue } from '../../../../shared/lib/local-date.utils';
import { normalizeMealType, resolveMealTypeByClock } from '../../../../shared/lib/meal-type.util';
import { normalizeSatietyLevel } from '../../../../shared/lib/satiety-level.utils';
import type { FoodClarification, FoodClarificationOption, FoodNutritionResponse, FoodVisionItem } from '../../../../shared/models/ai.data';
import { profileInputFields } from '../../../../shared/platform/profile-instant';
import type { AiInputBarMealDetails } from '../ai-input-bar.types';
import { AiPhotoReviewComponent } from '../ai-photo-review/ai-photo-review';
import { AiClarificationsComponent } from './ai-clarifications';
import { AiDailyBalanceComponent } from './ai-daily-balance';
import { AiPhotoDetailsPanelComponent } from './ai-photo-details-panel/ai-photo-details-panel';
import { AiPhotoEditListComponent } from './ai-photo-edit-list/ai-photo-edit-list';
import { AiPhotoPreviewComponent } from './ai-photo-preview/ai-photo-preview';
import { AiPhotoProductsHeaderComponent } from './ai-photo-products-header';
import { AiPhotoResultActionsComponent } from './ai-photo-result-actions/ai-photo-result-actions';
import { AiPhotoResultHeaderComponent } from './ai-photo-result-header';
import type {
    AiDetailsToggleView,
    AiEditActionView,
    AiEditUnitOption,
    AiPhotoAnnotation,
    AiPhotoEditApplied,
    AiResultRow,
} from './ai-photo-result-lib/ai-photo-result.types';
import { answerQuestion, maxPortion, portionAmount, resizeMeal } from './ai-photo-result-lib/ai-portion';
import { AiPhotoResultRowsComponent } from './ai-photo-result-rows/ai-photo-result-rows';

const PERCENT_SCALE = 100;
const MIN_AMOUNT = 0.001;

type AiPhotoResultDialogState = {
    initialMealType?: () => string | null;
    sourceText?: () => string | null;
    reviewPhoto?: () => boolean;
    recognitionId?: () => string | null;
    clarifications?: () => FoodClarification[] | null | undefined;
    initialMealInstant?: Date | null;
    initialMealTimeZone?: string;
    imageUrl: () => string | null;
    submitLabelKey: () => string;
    showDetails: () => boolean;
    results: () => FoodVisionItem[];
    isAnalyzing: () => boolean;
    isPreparing: () => boolean;
    isNutritionLoading: () => boolean;
    nutrition: () => FoodNutritionResponse | null;
    errorKey: () => string | null;
    nutritionErrorKey: () => string | null;
    isProcessing: () => boolean;
};

@Component({
    selector: 'fd-ai-photo-result',
    imports: [
        TranslatePipe,
        FdUiSegmentedToggleComponent,
        FdUiButtonComponent,
        AiPhotoReviewComponent,
        AiDailyBalanceComponent,
        AiClarificationsComponent,
        AiPhotoProductsHeaderComponent,
        AiPhotoResultHeaderComponent,
        AiPhotoPreviewComponent,
        AiPhotoResultActionsComponent,
        AiPhotoEditListComponent,
        AiPhotoResultRowsComponent,
        AiPhotoDetailsPanelComponent,
    ],
    templateUrl: './ai-photo-result.html',
    styleUrl: './ai-photo-result.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AiPhotoResultComponent {
    private readonly translateService = inject(TranslateService);
    private readonly dialogState = inject<AiPhotoResultDialogState | null>(FD_UI_DIALOG_DATA, { optional: true });
    private readonly state = this.dialogState !== null && typeof this.dialogState.results === 'function' ? this.dialogState : null;

    protected readonly activeLang = injectCurrentLanguage();
    private readonly unitOptions = ['g', 'ml', 'pcs'] as const;

    public readonly recognitionId = input<string | null>(null);
    public readonly initialMealType = input<string | null>(null);
    public readonly clarifications = input<FoodClarification[] | null | undefined>([]);
    public readonly allowReanalysis = input(true);
    public readonly modal = input(false);
    public readonly retryNutritionRequested = output();
    public readonly photoConfirmed = output<string>();
    protected readonly reviewPhoto = computed(() => this.state?.reviewPhoto?.() ?? false);
    protected readonly sourceDescription = computed(() => this.state?.sourceText?.() ?? this.sourceText());
    protected readonly currentId = computed(() => this.state?.recognitionId?.() ?? this.recognitionId());
    protected readonly fractionValue = computed(() => String(this.fraction()));
    protected readonly fraction = linkedSignal({ source: this.currentId, computation: () => 1 });
    protected readonly questionsHidden = linkedSignal({ source: this.currentId, computation: () => false });
    protected readonly questions = computed(() =>
        this.questionsHidden() ? [] : (this.state?.clarifications?.() ?? this.clarifications() ?? []),
    );
    private readonly additions = linkedSignal({ source: this.currentId, computation: () => new Map<number, number>() });
    protected readonly portionOptions = [
        { value: '0.5', label: '½' },
        { value: '0.75', label: '¾' },
        { value: '1', labelKey: 'AI_REVIEW.ALL' },
    ];
    protected readonly invalidWeights = linkedSignal({ source: this.currentId, computation: () => new Set<number>() });
    protected readonly footerVisible = computed(() => this.showProducts() && !this.editor.isEditing());
    protected readonly portionDisabled = computed(() => this.isBusy() || this.invalidWeights().size > 0 || this.verified() === null);
    protected readonly canReanalyze = computed(() => this.allowReanalysis() && this.invalidWeights().size === 0);
    protected readonly reviewError = computed(() =>
        this.invalidWeights().size > 0 ? 'AI_REVIEW.INVALID_AMOUNT' : this.resolvedErrorKey(),
    );
    protected readonly nutritionError = computed(() =>
        this.needsRetry() ? (this.resolvedNutritionErrorKey() ?? 'MEAL_MANAGE.PHOTO_AI_DIALOG.NUTRITION_ERROR') : null,
    );
    protected readonly isBusy = computed(
        () => this.resolvedIsProcessing() || this.resolvedIsAnalyzing() || this.resolvedIsNutritionLoading() || this.resolvedIsPreparing(),
    );
    public readonly initialMealInstant = input<Date | null>(null);
    public readonly initialMealTimeZone = input<string>();
    public readonly titleKey = input<string>('AI_REVIEW.TITLE');
    public readonly imageUrl = input<string | null>(null);
    public readonly sourceText = input<string | null>(null);
    public readonly sourceTextLabelKey = input<string>('AI_INPUT_BAR.TEXT_PREVIEW_LABEL');
    public readonly submitLabelKey = input<string>('AI_INPUT_BAR.ADD_ACTION');
    public readonly showDetails = input(false);
    public readonly results = input<FoodVisionItem[]>([]);
    public readonly isAnalyzing = input(false);
    public readonly isPreparing = input(false);
    public readonly isNutritionLoading = input(false);
    public readonly nutrition = input<FoodNutritionResponse | null>(null);
    public readonly errorKey = input<string | null>(null);
    public readonly nutritionErrorKey = input<string | null>(null);
    public readonly isProcessing = input(false);

    protected readonly resolvedImageUrl = computed(() => this.state?.imageUrl() ?? this.imageUrl());
    protected readonly resolvedSubmitLabelKey = computed(() =>
        this.resolvedShowDetails() ? 'AI_REVIEW.SAVE' : (this.state?.submitLabelKey() ?? this.submitLabelKey()),
    );
    protected readonly resolvedShowDetails = computed(() => this.state?.showDetails() ?? this.showDetails());
    protected readonly resolvedResults = computed(() => this.state?.results() ?? this.results());
    protected readonly resolvedIsAnalyzing = computed(() => this.state?.isAnalyzing() ?? this.isAnalyzing());
    protected readonly resolvedIsPreparing = computed(() => this.state?.isPreparing() ?? this.isPreparing());
    protected readonly resolvedIsNutritionLoading = computed(() => this.state?.isNutritionLoading() ?? this.isNutritionLoading());
    protected readonly resolvedNutrition = computed(() => this.state?.nutrition() ?? this.nutrition());
    protected readonly resolvedErrorKey = computed(() => this.state?.errorKey() ?? this.errorKey());
    protected readonly resolvedNutritionErrorKey = computed(() => this.state?.nutritionErrorKey() ?? this.nutritionErrorKey());
    protected readonly resolvedIsProcessing = computed(() => this.state?.isProcessing() ?? this.isProcessing());

    public readonly dismissed = output();
    public readonly addToMeal = output<AiInputBarMealDetails>();
    public readonly editApplied = output<AiPhotoEditApplied>();
    public readonly reanalyzeRequested = output();

    protected readonly showProducts = computed(
        () => Boolean(this.resolvedImageUrl()) || this.resolvedResults().length > 0 || Boolean(this.resolvedErrorKey()),
    );
    protected readonly editor = new AiPhotoEditor();
    protected readonly isDetailsExpanded = signal(false);
    protected readonly detailsOpen = computed(() => this.resolvedShowDetails() && this.isDetailsExpanded() && !this.editor.isEditing());
    protected readonly verified = computed(() => reconcileAiNutrition(this.resolvedResults(), this.resolvedNutrition()));
    protected readonly rowItems = computed(() =>
        this.recognizedPortions().map(x => ({ item: x.item, index: x.index, unit: this.resolveUnitLabel(x.item.unit) })),
    );
    protected readonly showBalance = computed(() => this.resolvedShowDetails() && this.verified() !== null);
    protected readonly zone = computed(() => this.state?.initialMealTimeZone ?? this.initialMealTimeZone());
    protected readonly pickedType = linkedSignal(() => normalizeMealType(this.state?.initialMealType?.() ?? this.initialMealType()));
    protected readonly mealType = computed(() => {
        const [hour, minute] = this.detailsTime().split(':').map(Number);
        return this.pickedType() ?? resolveMealTypeByClock(hour ?? 0, minute ?? 0);
    });
    protected changeType(value: string): void {
        this.pickedType.set(normalizeMealType(value));
    }
    protected readonly needsRetry = computed(() => !this.isBusy() && this.resolvedResults().length > 0 && this.verified() === null);
    protected readonly dayCalories = computed(() => this.verified()?.calories ?? 0);
    protected readonly isModal = computed(() => Boolean(this.state) || this.modal() || Boolean(this.resolvedImageUrl()));
    protected readonly annotationsVisible = signal(true);
    protected readonly selectedAnnotationId = signal<string | null>(null);
    private readonly defaultInstant = linkedSignal({
        source: () => this.state?.initialMealInstant ?? this.initialMealInstant(),
        computation: instant => instant ?? new Date(),
    });
    private readonly profileClock = computed(() => {
        const zone = this.state?.initialMealTimeZone ?? this.initialMealTimeZone();
        return zone === undefined ? undefined : { zone, original: this.defaultInstant() };
    });
    private readonly defaultFields = computed(() => {
        const clock = this.profileClock();
        return clock === undefined
            ? { date: formatDateInputValue(this.defaultInstant()), time: formatTimeInputValue(this.defaultInstant()) }
            : profileInputFields(clock.original, clock.zone);
    });
    protected readonly detailsDate = linkedSignal(() => this.defaultFields().date);
    protected readonly detailsTime = linkedSignal(() => this.defaultFields().time);
    protected readonly detailsComment = signal('');
    protected readonly preMealSatietyLevel = signal<number | null>(null);
    protected readonly postMealSatietyLevel = signal<number | null>(null);
    private readonly recognizedPortions = computed(() =>
        alignAiPhotoNutrition(this.resolvedResults(), this.verified() ?? this.resolvedNutrition()),
    );
    protected readonly resultRows = computed<AiResultRow[]>(() =>
        this.recognizedPortions().map(({ item, index, nutrition }) => ({
            key: item.nameEn,
            annotationId: nutrition !== null && hasReliableLocation(item) ? `${item.nameEn}-${index}` : null,
            displayName: this.resolveDisplayName(item),
            amountLabel: this.resolveAmountLabel(item),
            calories: nutrition?.calories ?? null,
        })),
    );
    protected readonly annotations = computed<AiPhotoAnnotation[]>(() => {
        const annotations = this.recognizedPortions().flatMap(({ item, index, nutrition }, position) => {
            if (nutrition === null || !hasReliableLocation(item)) {
                return [];
            }
            const centerX = item.centerX * PERCENT_SCALE;
            const centerY = item.centerY * PERCENT_SCALE;
            return [
                {
                    id: `${item.nameEn}-${index}`,
                    name: this.resolveDisplayName(item),
                    amountLabel: this.resolveAmountLabel(item),
                    centerX,
                    centerY,
                    number: position + 1,
                    calories: Math.round(nutrition.calories),
                    protein: Math.round(nutrition.protein),
                    fat: Math.round(nutrition.fat),
                    carbs: Math.round(nutrition.carbs),
                },
            ];
        });
        return annotations;
    });
    private readonly questionPin = computed(() => {
        const index = this.questions()[0]?.itemIndex;
        return index === undefined ? null : `${this.resolvedResults()[index]?.nameEn}-${index}`;
    });
    protected readonly activeAnnotationId = computed(
        () =>
            this.annotations().find(annotation => annotation.id === this.selectedAnnotationId())?.id ??
            this.annotations().find(pin => pin.id === this.questionPin())?.id ??
            this.annotations().at(0)?.id ??
            null,
    );
    protected readonly editActionView = computed<AiEditActionView>(() =>
        this.editor.isEditing()
            ? {
                  variant: 'primary',
                  fill: 'solid',
                  labelKey: 'MEAL_MANAGE.PHOTO_AI_DIALOG.SAVE',
              }
            : {
                  variant: 'secondary',
                  fill: 'outline',
                  labelKey: 'MEAL_MANAGE.PHOTO_AI_DIALOG.EDIT_BUTTON',
              },
    );
    protected readonly detailsToggleView = computed<AiDetailsToggleView>(() =>
        this.isDetailsExpanded()
            ? {
                  icon: 'expand_less',
                  labelKey: 'MEAL_DETAILS.HIDE',
              }
            : {
                  icon: 'expand_more',
                  labelKey: 'MEAL_DETAILS.ADD',
              },
    );
    protected readonly submitDisabled = computed(
        () =>
            this.resolvedResults().length === 0 ||
            this.verified() === null ||
            this.invalidWeights().size > 0 ||
            this.resolvedIsAnalyzing() ||
            this.resolvedIsPreparing() ||
            this.resolvedIsNutritionLoading() ||
            this.resolvedIsProcessing(),
    );
    protected readonly editUnitOptions = computed<AiEditUnitOption[]>(() =>
        this.unitOptions.map(unit => ({
            value: unit,
            label: this.resolveUnitLabel(unit),
        })),
    );

    private resolveDisplayName(item: FoodVisionItem): string {
        const localName = item.nameLocal?.trim() ?? '';
        const name = localName.length > 0 ? localName : item.nameEn.trim();
        return name.replace(/^./u, first => first.toLocaleUpperCase());
    }

    private resolveAmountLabel(item: FoodVisionItem): string {
        const amount = new Intl.NumberFormat(this.activeLang(), { maximumFractionDigits: 20 }).format(item.amount);
        return `${amount} ${this.resolveUnitLabel(item.unit)}`.trim();
    }

    private resolveUnitLabel(unit: string): string {
        const unitKey = resolveAiPhotoUnitKey(unit);
        return unitKey !== null ? this.translateService.instant(unitKey) : unit;
    }

    protected changePortion(selected: string): void {
        const value = Number(selected);
        const current = this.fraction();
        const nutrition = this.verified();
        if (nutrition === null || current === value || this.isBusy() || this.invalidWeights().size > 0) {
            return;
        }
        const update = resizeMeal(this.resolvedResults(), nutrition, item => portionAmount((item.amount * value) / current));
        if (update !== null) {
            this.fraction.set(value);
            this.editApplied.emit(update);
        }
    }
    protected changeAmount({ index, amount }: { index: number; amount: number }): void {
        const nutrition = this.verified();
        if (nutrition === null || this.isBusy()) {
            return;
        }
        const valid = Number.isFinite(amount) && amount >= MIN_AMOUNT && amount <= maxPortion;
        this.invalidWeights.update(previous => {
            const next = new Set(previous);
            if (valid) {
                next.delete(index);
            } else {
                next.add(index);
            }
            return next;
        });
        if (!valid) {
            return;
        }
        const update = resizeMeal(this.resolvedResults(), nutrition, (item, i) => (i === index ? amount : item.amount));
        if (update !== null) {
            this.editApplied.emit(update);
        }
    }
    protected answer({ step, choice }: { step: number; choice: FoodClarificationOption }): void {
        const question = this.questions()[step];
        const nutrition = this.verified();
        if (question === undefined || nutrition === null || this.isBusy()) {
            return;
        }
        const items = this.resolvedResults();
        const additions = this.additions();
        const update = answerQuestion(items, nutrition, {
            itemIndex: question.itemIndex,
            choice,
            portion: this.fraction(),
            previousAddition: additions.get(step),
        });
        if (update === null) {
            return;
        }
        if (choice.action === 'add') {
            this.rememberAddition(step, choice.amount, items.length);
        }
        this.editApplied.emit(update);
        const index = question.itemIndex;
        this.selectedAnnotationId.set(`${update.items[index]?.nameEn}-${index}`);
    }

    private rememberAddition(step: number, amount: number, length: number): void {
        const additions = new Map(this.additions());
        const previous = additions.get(step);
        if (previous !== undefined && amount === 0) {
            additions.delete(step);
            for (const [id, index] of additions) {
                if (index > previous) {
                    additions.set(id, index - 1);
                }
            }
        } else if (amount > 0) {
            additions.set(step, previous ?? length);
        }
        this.additions.set(additions);
    }

    protected startEditing(): void {
        this.invalidWeights.set(new Set());
        this.editor.start(this.resolvedResults(), this.verified());
    }

    protected applyEditing(): void {
        const edit = this.editor.apply(this.verified());
        if (edit !== null) {
            this.questionsHidden.set(true);
            this.invalidWeights.set(new Set());
            this.editApplied.emit({ items: edit.items, nutrition: edit.items.length === 0 ? null : edit.nutrition });
        }
    }

    protected applyEditAction(): void {
        if (this.editor.isEditing()) {
            this.applyEditing();
            return;
        }

        this.startEditing();
    }

    protected toggleDetails(): void {
        this.isDetailsExpanded.update(value => !value);
    }

    protected toggleAnnotations(): void {
        this.annotationsVisible.update(visible => !visible);
    }

    protected selectAnnotation(id: string): void {
        this.selectedAnnotationId.set(id);
    }

    protected updateDetailsDate(value: string): void {
        this.detailsDate.set(value);
    }

    protected updateDetailsTime(value: string): void {
        this.detailsTime.set(value);
    }

    protected updateDetailsComment(value: string): void {
        this.detailsComment.set(value);
    }

    protected emitAddToMeal(): void {
        const profileClock = this.profileClock();
        this.addToMeal.emit({
            ...(profileClock === undefined ? {} : { profileClock }),
            ...(this.pickedType() === null ? {} : { mealType: this.mealType() }),
            date: this.detailsDate(),
            time: this.detailsTime(),
            comment: this.detailsComment().trim().length > 0 ? this.detailsComment().trim() : null,
            preMealSatietyLevel: normalizeSatietyLevel(this.preMealSatietyLevel()),
            postMealSatietyLevel: normalizeSatietyLevel(this.postMealSatietyLevel()),
        });
    }
}
