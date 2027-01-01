import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { type FdUiToastRef, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, finalize, type Observable, of, switchMap, take, tap } from 'rxjs';

import type { AiInputBarResult } from '../../../../components/shared/ai-input-bar/ai-input-bar.types';
import type { Meal } from '../../../../shared/models/meal.data';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { isExistingMealLocalDateTime } from '../meal-date-input.utils';
import { AiMealCreateService } from './ai-meal-create.service';

function saveErrorKey(error: unknown): string {
    const body: unknown = error instanceof HttpErrorResponse ? error.error : null;
    const code = typeof body === 'object' && body !== null && 'error' in body ? body.error : null;
    if (code === 'Meal.RecognitionConflict') {
        return 'AI_REVIEW.ALREADY_SAVED';
    }
    if (code === 'Meal.RecognitionDeleted') {
        return 'AI_REVIEW.DELETED';
    }
    return 'AI_INPUT_BAR.CREATE_MEAL_ERROR';
}

@Injectable()
export class AiMealCreateFacade {
    private readonly aiMealCreateService = inject(AiMealCreateService);
    private readonly toastService = inject(FdUiToastService);
    private readonly translateService = inject(TranslateService);
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private saveErrorToast?: FdUiToastRef;
    private readonly savingCount = signal(0);
    private readonly clearVersion = signal(0);

    public readonly isSaving = computed(() => this.savingCount() > 0);
    public readonly clearToken = this.clearVersion.asReadonly();
    public readonly errorKey = signal<string | null>(null);

    public createFromAiResult(result: AiInputBarResult): Observable<Meal | null> {
        if (this.isSaving()) {
            return of(null);
        }

        this.saveErrorToast?.dismiss();
        this.saveErrorToast = undefined;
        const { date = '', time = '' } = result;
        const hasClock = result.profileClock !== undefined || (date.length > 0 && time.length > 0);
        if (hasClock && !isExistingMealLocalDateTime(date, time, result.profileClock?.zone)) {
            return this.reportSaveError('MEAL_MANAGE.NONEXISTENT_TIME');
        }

        this.errorKey.set(null);
        this.savingCount.update(count => count + 1);

        return this.aiMealCreateService.createFromAiResult(result).pipe(
            tap(() => {
                this.invalidation.reportMealMutation(result.operationId === undefined ? 'progress' : 'custom');
                this.clearVersion.update(version => version + 1);
                if (result.operationId !== undefined) {
                    this.offerUndo(result.operationId);
                }
            }),
            catchError((error: unknown) => this.reportSaveError(saveErrorKey(error))),
            finalize(() => {
                this.savingCount.update(count => Math.max(0, count - 1));
            }),
        );
    }

    private offerUndo(operationId: string): void {
        const ref = this.toastService.success(this.translateService.instant('AI_REVIEW.SAVED'), {
            key: operationId,
            action: this.translateService.instant('AI_REVIEW.UNDO'),
            duration: 10_000,
        });
        ref.onAction()
            .pipe(
                take(1),
                switchMap(() => this.aiMealCreateService.undo(operationId)),
            )
            .subscribe({
                next: () => {
                    this.invalidation.reportMealMutation('custom');
                    this.toastService.success(this.translateService.instant('AI_REVIEW.UNDONE'));
                },
                error: () => {
                    this.invalidation.reportMealMutation('custom');
                    this.toastService.error(this.translateService.instant('AI_REVIEW.UNDO_ERROR'));
                },
            });
    }

    private reportSaveError(errorKey: string): Observable<null> {
        this.errorKey.set(errorKey);
        this.saveErrorToast = this.toastService.error(this.translateService.instant(errorKey));
        return of(null);
    }
}
