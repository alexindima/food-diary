import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { DashboardCardShellComponent } from '../../../components/dashboard-card-shell/dashboard-card-shell';
import { WeightTrendCardComponent } from '../../../components/weight-trend-card/weight-trend-card';
import { DashboardBlockContentDirective } from '../../dashboard-lib/dashboard-block-host.directive';
import type { DashboardBlockState, DashboardWeightTrendPoint } from '../../dashboard-lib/dashboard-view.types';
import { DashboardBlockComponent } from '../dashboard-block/dashboard-block';
import { DashboardMeasurementSkeletonComponent } from './dashboard-measurement-skeleton';

@Component({
    selector: 'fd-dashboard-trend-block',
    imports: [
        DashboardBlockContentDirective,
        DashboardBlockComponent,
        DashboardCardShellComponent,
        DashboardMeasurementSkeletonComponent,
        WeightTrendCardComponent,
    ],
    templateUrl: './dashboard-trend-block.html',
    styleUrl: '../../dashboard.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardTrendBlockComponent {
    public readonly shouldRender = input.required<boolean>();
    public readonly state = input.required<DashboardBlockState>();
    public readonly cardClass = input.required<string>();
    public readonly current = input.required<number | null>();
    public readonly day = input.required<string>();
    public readonly currentDate = input<string | null>(null);
    public readonly change = input.required<number | null>();
    public readonly points = input.required<DashboardWeightTrendPoint[]>();
    public readonly isLoading = input.required<boolean>();
    public readonly titleKey = input<string>('WEIGHT_CARD.TITLE');
    public readonly measurementKind = input<'weight' | 'length'>('weight');
    public readonly emptyStateKey = input<string>('WEIGHT_TREND_CARD.NO_DATA');
    public readonly actionLabelKey = input<string>('WEIGHT_TREND_CARD.ADD_WEIGHT');
    public readonly actionRoute = input<string>('/weight-history');
    public readonly firstMeasurementKey = input<string>('WEIGHT_TREND_CARD.FIRST_MEASUREMENT');
    public readonly iconName = input<string>('monitor_weight');
    public readonly accentColor = input<string>('var(--fd-color-blue-500)');
    public readonly targetValue = input<number | null>(null);

    public readonly blockToggle = output();

    protected activate(): void {
        if (this.state().inert !== null) {
            this.blockToggle.emit();
        }
    }
}
