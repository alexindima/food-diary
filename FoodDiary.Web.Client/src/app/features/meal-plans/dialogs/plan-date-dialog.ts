import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDateInputComponent } from 'fd-ui-kit/date-input/fd-ui-date-input';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import type { MealPlanId } from '../../../shared/models/semantics/entity-id';
import { dateSpan, shiftDay, todayKey } from '../lib/plan-calendar';
import { PlanWorkflowService } from '../lib/plan-workflow.service';
import type { MealPlan } from '../models/meal-plan.data';
import { injectPlanAction } from './plan-action';
export type PlanDateDialogData = { plan: MealPlan; today: string };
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
    protected save(): void {
        if (this.range().length === 0) {
            return;
        }
        this.action.submit(this.plans.start(this.data.plan.id, this.date()), 'MEAL_PLANS.UI.DATE_ERROR', 'MEAL_PLANS.UI.STARTED');
    }
    protected finish(): void {
        this.action.submit(this.plans.finish(this.data.plan.id), 'MEAL_PLANS.UI.DATE_ERROR', 'MEAL_PLANS.UI.FINISHED');
    }
}
