import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { DashboardCardShellComponent } from '../../../components/dashboard-card-shell/dashboard-card-shell';
import { HydrationCardComponent } from '../../../components/hydration-card/hydration-card';
import type { HydrationHistoryAction } from '../../../lib/hydration-history';
import { DashboardBlockContentDirective } from '../../dashboard-lib/dashboard-block-host.directive';
import type { DashboardBlockState, DashboardHydrationCardState } from '../../dashboard-lib/dashboard-view.types';
import { DashboardBlockComponent } from '../dashboard-block/dashboard-block';
import { DashboardHydrationSkeletonComponent } from './dashboard-hydration-skeleton';

@Component({
    selector: 'fd-dashboard-hydration-block',
    imports: [
        DashboardBlockContentDirective,
        DashboardBlockComponent,
        DashboardHydrationSkeletonComponent,
        DashboardCardShellComponent,
        HydrationCardComponent,
    ],
    templateUrl: './dashboard-hydration-block.html',
    styleUrl: '../../dashboard.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardHydrationBlockComponent {
    public readonly shouldRender = input.required<boolean>();
    public readonly state = input.required<DashboardBlockState>();
    public readonly cardState = input.required<DashboardHydrationCardState>();
    public readonly isLoading = input.required<boolean>();
    public readonly canAdd = input.required<boolean>();
    public readonly undoEntryId = input<string | null>(null);

    public readonly blockToggle = output();
    public readonly addClick = output<number>();
    public readonly historyAction = output<HydrationHistoryAction>();
    public readonly goalAction = output();
}
