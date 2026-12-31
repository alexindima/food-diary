import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, EMPTY, map, type Observable, throwError } from 'rxjs';

import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../shared/i18n/localized-number.pipe';
import { getRecordProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';
import type { CalendarDate } from '../../../shared/models/semantics/date-value';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { type MealPlanDiaryEntry, MealPlanDiaryFacade, type MealPlanProductDiaryEntry } from '../lib/meal-plan-diary.facade';
import type { MealPlanNutritionItem } from '../lib/meal-plan-view.mapper';
import { injectPlanAction } from './plan-action';

export type PlanEntryContext = { date: string; caption: string; readonly: boolean };
export type PlanEntryDialogResult = 'reloadDiary' | 'reloadPlan' | { openDiary: CalendarDate };

@Component({
    selector: 'fd-plan-entry-frame',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiDialogComponent, FdUiDialogFooterDirective, LocalizedNumberPipe],
    templateUrl: './plan-entry-frame.html',
    styleUrl: './plan-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanEntryFrameComponent {
    protected readonly data = inject<PlanEntryContext>(FD_UI_DIALOG_DATA);
    protected readonly ref = inject<FdUiDialogRef<unknown, PlanEntryDialogResult>>(FdUiDialogRef);
    private readonly diary = inject(MealPlanDiaryFacade);
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    protected readonly language = injectCurrentLanguage();
    private readonly action = injectPlanAction(this.ref);

    public readonly mealTypeKey = input.required<string>();
    public readonly entry = input.required<MealPlanDiaryEntry | MealPlanProductDiaryEntry | null>();
    public readonly nutrition = input.required<MealPlanNutritionItem[]>();
    public readonly invalid = input(false);
    public readonly saveEntry = input.required<() => Observable<unknown>>();
    // eslint-disable-next-line local/prefer-protected-template-members -- Both dialogs read this through #frame to lock their projected controls.
    public readonly busy = this.action.busy;
    protected readonly confirming = signal(false);

    protected save(): void {
        if (this.busy() || this.data.readonly || this.data.date.length === 0) {
            return;
        }
        const entry = this.entry();
        const removing = entry !== null && this.confirming();
        if (removing ? !entry.canRemoveFromPlan : this.invalid()) {
            return;
        }
        const request: Observable<unknown> = removing ? this.diary.remove(entry) : this.saveEntry()();
        this.action.submit(
            request.pipe(
                map((): PlanEntryDialogResult => 'reloadDiary'),
                catchError((error: unknown) => this.handleConflict(error)),
            ),
            'MEAL_PLANS.UI.WRITE_ERROR',
            removing ? 'MEAL_PLANS.UI.REMOVED' : 'MEAL_PLANS.UI.SAVED',
        );
    }

    private handleConflict(error: unknown): Observable<never> {
        if (!(error instanceof HttpErrorResponse)) {
            return throwError(() => error);
        }
        const body = getRecordProperty(error, 'error');
        const code = getStringProperty(body, 'error') ?? getStringProperty(body, 'code');
        const adding = this.entry() === null;
        if (error.status === HTTP_STATUS.NotFound) {
            if (code === 'Product.NotAccessible') {
                return this.refresh('MEAL_PLANS.UI.RECIPE_UNAVAILABLE', 'reloadPlan');
            }
            return adding ? throwError(() => error) : this.refresh('MEAL_PLANS.UI.ENTRY_CONFLICT', 'reloadDiary');
        }
        if (error.status !== HTTP_STATUS.Conflict) {
            return throwError(() => error);
        }
        if (code === 'Recipe.ServingConflict') {
            return this.refresh('MEAL_PLANS.UI.RECIPE_CONFLICT', 'reloadPlan');
        }
        if (code === 'Product.MeasurementConflict') {
            return this.refresh('MEAL_PLANS.UI.PRODUCT_CONFLICT', 'reloadPlan');
        }
        if (adding) {
            // The plan might have changed, or another device may already have logged this entry.
            this.invalidation.reportMealMutation();
            return this.refresh('MEAL_PLANS.UI.ADD_CONFLICT', 'reloadPlan');
        }
        return this.refresh('MEAL_PLANS.UI.ENTRY_CONFLICT', 'reloadDiary');
    }

    private refresh(message: string, result: PlanEntryDialogResult): Observable<never> {
        this.toast.error(this.translate.instant(message));
        this.ref.close(result);
        return EMPTY;
    }
}
