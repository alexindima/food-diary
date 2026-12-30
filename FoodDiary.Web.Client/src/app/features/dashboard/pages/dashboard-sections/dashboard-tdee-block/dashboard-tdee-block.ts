import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { DashboardCardShellComponent } from '../../../components/dashboard-card-shell/dashboard-card-shell';
import { TdeeInsightCardComponent } from '../../../components/tdee-insight-card/tdee-insight-card';
import { DashboardBlockContentDirective } from '../../dashboard-lib/dashboard-block-host.directive';
import type { DashboardBlockState, DashboardTdeeInsight } from '../../dashboard-lib/dashboard-view.types';
import { DashboardBlockComponent } from '../dashboard-block/dashboard-block';
import { DashboardTdeeSkeletonComponent } from './dashboard-tdee-skeleton';

@Component({
    selector: 'fd-dashboard-tdee-block',
    imports: [
        DashboardBlockContentDirective,
        DashboardBlockComponent,
        DashboardCardShellComponent,
        TdeeInsightCardComponent,
        DashboardTdeeSkeletonComponent,
    ],
    templateUrl: './dashboard-tdee-block.html',
    styleUrl: '../../dashboard.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardTdeeBlockComponent {
    public readonly shouldRender = input.required<boolean>();
    public readonly state = input.required<DashboardBlockState>();
    public readonly insight = input.required<DashboardTdeeInsight>();
    public readonly expectSetup = input(false);
    public readonly dailyGoal = input<number | null>(null);
    public readonly isHistorical = input(false);
    public readonly isLoading = input.required<boolean>();
    public readonly isApplyingGoal = input(false);

    public readonly blockToggle = output();
    public readonly profileAction = output();
    public readonly goalsAction = output();
    public readonly mealAction = output();
    public readonly weightAction = output();
    public readonly applyGoal = output<number>();

    protected activate(): void {
        if (this.state().inert !== null) {
            this.blockToggle.emit();
        }
    }
}
