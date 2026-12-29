import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { SkeletonComponent } from '../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../shared/i18n/localized-number.pipe';
import type { ShoppingListId } from '../../../shared/models/semantics/entity-id';
import { mealPlanErrorKey } from '../lib/meal-plan-errors';
import { dateSpan, shiftDay } from '../lib/plan-calendar';
import { type MealPlanRange, PlanWorkflowService } from '../lib/plan-workflow.service';
import type { MealPlan } from '../models/meal-plan.data';
import { injectPlanAction } from './plan-action';
export type PlanShoppingDialogData = { plan: MealPlan; day: number };
type Scope = 'one' | 'three' | 'all';
const THREE_DAYS = 3;
@Component({
    selector: 'fd-plan-shopping-dialog',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiSegmentedToggleComponent,
        LocalizedNumberPipe,
        SkeletonComponent,
    ],
    templateUrl: './plan-shopping-dialog.html',
    styleUrl: './plan-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanShoppingDialogComponent {
    protected readonly data = inject<PlanShoppingDialogData>(FD_UI_DIALOG_DATA);
    protected readonly ref = inject<FdUiDialogRef<PlanShoppingDialogComponent, ShoppingListId>>(FdUiDialogRef);
    private readonly plans = inject(PlanWorkflowService);

    protected readonly language = injectCurrentLanguage();

    protected readonly action = injectPlanAction(this.ref);

    protected readonly scope = signal<Scope>(this.data.plan.isActive === true || this.data.plan.durationDays === 1 ? 'one' : 'all');
    protected readonly options = this.buildOptions();
    private buildOptions(): Array<FdUiSegmentedToggleOption<Scope>> {
        const choices: Array<FdUiSegmentedToggleOption<Scope>> = [{ value: 'one', labelKey: 'MEAL_PLANS.UI.ONE' }];
        if (this.data.plan.durationDays - this.data.day + 1 >= THREE_DAYS && this.data.plan.durationDays > THREE_DAYS) {
            choices.push({ value: 'three', labelKey: 'MEAL_PLANS.UI.THREE' });
        }
        if (this.data.plan.durationDays > 1) {
            choices.push({ value: 'all', labelKey: 'MEAL_PLANS.UI.ALL' });
        }
        return choices;
    }
    private readonly range = computed<MealPlanRange>(() =>
        this.scope() === 'all'
            ? { fromDay: 1, dayCount: this.data.plan.durationDays }
            : { fromDay: this.data.day, dayCount: this.scope() === 'three' ? THREE_DAYS : 1 },
    );
    protected readonly lastDay = computed(() => this.range().fromDay + this.range().dayCount - 1);
    protected readonly previewError = computed(() => mealPlanErrorKey(this.preview.error(), 'MEAL_PLANS.ERROR_SHOPPING_LIST'));
    protected readonly caption = computed(() => {
        const start = this.data.plan.startDate;
        return typeof start === 'string' ? dateSpan(shiftDay(start, this.range().fromDay - 1), this.range().dayCount, this.language()) : '';
    });
    protected readonly preview = rxResource({
        params: () => this.range(),
        stream: ({ params }) => this.plans.previewShoppingList(this.data.plan.id, params),
    });
    protected readonly items = computed(() => (this.preview.hasValue() ? this.preview.value() : []));
    protected create(): void {
        if (this.action.busy() || this.items().length === 0 || this.preview.isLoading()) {
            return;
        }
        this.action.submit(
            this.plans.generateShoppingList(this.data.plan.id, this.range()),
            'MEAL_PLANS.ERROR_SHOPPING_LIST',
            'MEAL_PLANS.UI.CREATED',
        );
    }
}
