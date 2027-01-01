import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { DayNutritionSummaryComponent } from '../../../../../components/shared/day-nutrition-summary/day-nutrition-summary';
import { DashboardCardShellComponent } from '../../../components/dashboard-card-shell/dashboard-card-shell';
import { DashboardBlockContentDirective } from '../../dashboard-lib/dashboard-block-host.directive';
import type { DashboardBlockState, DashboardSummaryData } from '../../dashboard-lib/dashboard-view.types';
import { DashboardBlockComponent } from '../dashboard-block/dashboard-block';
import { DashboardSummarySkeletonComponent } from './dashboard-summary-skeleton';

@Component({
    selector: 'fd-dashboard-summary-block',
    imports: [
        DashboardBlockContentDirective,
        DashboardBlockComponent,
        DashboardSummarySkeletonComponent,
        DashboardCardShellComponent,
        DayNutritionSummaryComponent,
    ],
    templateUrl: './dashboard-summary-block.html',
    styleUrl: '../../dashboard.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardSummaryBlockComponent {
    public readonly shouldRender = input.required<boolean>();
    public readonly state = input.required<DashboardBlockState>();
    public readonly isEditingLayout = input.required<boolean>();
    public readonly data = input.required<DashboardSummaryData>();

    public readonly blockToggle = output();
}
