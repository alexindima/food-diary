import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDateInputComponent } from 'fd-ui-kit/date-input/fd-ui-date-input';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, EMPTY, type Observable, tap, throwError } from 'rxjs';

import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import type { MealPlanId } from '../../../shared/models/semantics/entity-id';
import { dateSpan, shiftDay, todayKey } from '../lib/plan-calendar';
import { PlanWorkflowService } from '../lib/plan-workflow.service';
import type { MealPlan } from '../models/meal-plan.data';
import { injectPlanAction } from './plan-action';
export type PlanDateDialogData = { plan: MealPlan; today: string; finish: boolean };
type DateChoice = 'today' | 'tomorrow' | 'custom';
@Component({
    selector: 'fd-plan-date-dialog',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiSegmentedToggleComponent,
        FdUiDateInputComponent,
    ],
    templateUrl: './plan-date-dialog.html',
    styleUrl: './plan-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanDateDialogComponent {
    protected readonly data = inject<PlanDateDialogData>(FD_UI_DIALOG_DATA);
    protected readonly ref = inject<FdUiDialogRef<PlanDateDialogComponent, MealPlanId | null>>(FdUiDialogRef);
    private readonly plans = inject(PlanWorkflowService);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    protected readonly schedule = rxResource({
        stream: () =>
            this.plans.scheduleFor(this.data.plan).pipe(
                tap(snapshot => {
                    if (snapshot === null) {
                        this.refreshAfterConflict();
                    }
                }),
            ),
    });
    protected readonly original = computed(() => (this.schedule.hasValue() ? this.schedule.value() : null));
    protected readonly titleKey = this.data.finish
        ? 'MEAL_PLANS.UI.CONFIRM_END'
        : this.data.plan.isActive === true
          ? 'MEAL_PLANS.UI.EDIT'
          : 'MEAL_PLANS.UI.WHEN';
    protected readonly submitKey = this.data.finish
        ? 'MEAL_PLANS.UI.FINISH'
        : this.data.plan.isActive === true
          ? 'MEAL_PLANS.UI.SAVE'
          : 'MEAL_PLANS.UI.START';
    protected readonly hintKey = computed(() => {
        if (this.data.finish) {
            return 'MEAL_PLANS.UI.END_HINT';
        }
        if (this.data.plan.isActive === true) {
            return 'MEAL_PLANS.UI.KEEP';
        }
        return typeof this.original()?.replacing === 'string' ? 'MEAL_PLANS.UI.REPLACE' : 'MEAL_PLANS.UI.START_HINT';
    });

    protected readonly language = injectCurrentLanguage();

    protected readonly action = injectPlanAction(this.ref);

    protected readonly options: Array<FdUiSegmentedToggleOption<DateChoice>> = [
        { value: 'today', labelKey: 'MEAL_PLANS.UI.TODAY' },
        { value: 'tomorrow', labelKey: 'MEAL_PLANS.UI.TOMORROW' },
        { value: 'custom', labelKey: 'MEAL_PLANS.UI.CUSTOM' },
    ];
    protected readonly choice = signal<DateChoice>(this.data.plan.isActive === true ? 'custom' : 'today');
    protected readonly custom = signal<string | Date | null>(this.data.plan.startDate ?? this.data.today);
    protected readonly date = computed(() => {
        if (this.choice() !== 'custom') {
            return shiftDay(this.data.today, this.choice() === 'today' ? 0 : 1);
        }
        const raw = this.custom();
        return raw instanceof Date ? todayKey(raw) : (raw?.slice(0, 'yyyy-mm-dd'.length) ?? '');
    });
    protected readonly range = computed(() => dateSpan(this.date(), this.data.plan.durationDays, this.language()));
    protected readonly canSave = computed(
        () => this.original() !== null && (this.data.finish || this.range().length > 0) && !this.action.busy(),
    );
    protected save(): void {
        const original = this.original();
        if (original === null || !this.canSave()) {
            return;
        }
        const id = this.data.plan.id;
        const request: Observable<MealPlanId | null> = this.data.finish
            ? this.plans.finish(id, original.revision)
            : this.plans.start(id, this.date(), original.revision);
        this.action.submit(
            request.pipe(
                catchError((error: unknown) => {
                    if (error instanceof HttpErrorResponse && error.status === HTTP_STATUS.Conflict) {
                        this.refreshAfterConflict();
                        return EMPTY;
                    }
                    return throwError(() => error);
                }),
            ),
            'MEAL_PLANS.UI.DATE_ERROR',
            this.data.finish ? 'MEAL_PLANS.UI.FINISHED' : 'MEAL_PLANS.UI.STARTED',
        );
    }
    private refreshAfterConflict(): void {
        this.toast.error(this.translate.instant('MEAL_PLANS.UI.SCHEDULE_CONFLICT'));
        this.ref.close(this.data.plan.id);
    }
}
