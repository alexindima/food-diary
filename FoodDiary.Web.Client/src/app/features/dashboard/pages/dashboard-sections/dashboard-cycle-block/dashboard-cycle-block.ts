import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { CycleSummaryCardComponent } from '../../../components/cycle-summary-card/cycle-summary-card';
import { DashboardCardShellComponent } from '../../../components/dashboard-card-shell/dashboard-card-shell';
import { DashboardBlockContentDirective } from '../../dashboard-lib/dashboard-block-host.directive';
import type { DashboardBlockState, DashboardCycleCardState } from '../../dashboard-lib/dashboard-view.types';
import { DashboardBlockComponent } from '../dashboard-block/dashboard-block';
import { DashboardCycleSkeletonComponent } from './dashboard-cycle-skeleton';

@Component({
    selector: 'fd-dashboard-cycle-block',
    imports: [
        DashboardBlockContentDirective,
        DashboardBlockComponent,
        DashboardCardShellComponent,
        DashboardCycleSkeletonComponent,
        CycleSummaryCardComponent,
    ],
    templateUrl: './dashboard-cycle-block.html',
    styleUrl: '../../dashboard.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardCycleBlockComponent {
    public readonly shouldRender = input.required<boolean>();
    public readonly state = input.required<DashboardBlockState>();
    public readonly cardState = input.required<DashboardCycleCardState>();
    public readonly refresh = output();
    public readonly referenceDate = input.required<Date>();
    public readonly isLoading = input.required<boolean>();

    public readonly blockToggle = output();
    public readonly setupAction = output();
}
