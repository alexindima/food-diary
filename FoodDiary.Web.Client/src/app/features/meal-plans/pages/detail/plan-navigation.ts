import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { DAYS_IN_WEEK, type PlanView } from '../../lib/plan-calendar';
import { PlanMenuFacade } from '../../lib/plan-menu.facade';
import { PlanWeekComponent } from './plan-week';

@Component({
    selector: 'fd-plan-navigation',
    imports: [TranslatePipe, PlanWeekComponent, FdUiButtonComponent, FdUiSegmentedToggleComponent],
    templateUrl: './plan-navigation.html',
    styleUrl: './plan-navigation.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanNavigationComponent {
    protected readonly menu = inject(PlanMenuFacade);
    public readonly shopping = output();
    protected readonly more = computed(() => this.menu.days().length > DAYS_IN_WEEK);
    protected readonly options = computed<Array<FdUiSegmentedToggleOption<PlanView>>>(() => [
        { value: 'day', labelKey: 'MEAL_PLANS.UI.DAY' },
        { value: 'week', labelKey: this.menu.shortPlan() ? 'MEAL_PLANS.UI.ALL_DAYS' : 'MEAL_PLANS.UI.WEEK' },
    ]);
}
