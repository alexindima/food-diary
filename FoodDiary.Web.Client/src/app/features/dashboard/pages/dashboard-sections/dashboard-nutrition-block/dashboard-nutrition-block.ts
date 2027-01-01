import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import {
    type NutritionTrendGoals,
    type NutritionTrendInsight,
    type NutritionTrendPoint,
    NutritionWeeklyTrendCardComponent,
} from '../../../../../components/shared/nutrition-weekly-trend-card/nutrition-weekly-trend-card';
import { DashboardBlockContentDirective } from '../../dashboard-lib/dashboard-block-host.directive';
import type { DashboardBlockState } from '../../dashboard-lib/dashboard-view.types';
import { DashboardBlockComponent } from '../dashboard-block/dashboard-block';
import { DashboardNutritionSkeletonComponent } from './dashboard-nutrition-skeleton';

@Component({
    selector: 'fd-dashboard-nutrition-block',
    imports: [
        NutritionWeeklyTrendCardComponent,
        DashboardBlockComponent,
        DashboardNutritionSkeletonComponent,
        DashboardBlockContentDirective,
    ],
    templateUrl: './dashboard-nutrition-block.html',
    styleUrl: '../../dashboard.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardNutritionBlockComponent {
    public readonly shouldRender = input.required<boolean>();
    public readonly state = input.required<DashboardBlockState>();
    public readonly currentDate = input.required<Date>();
    public readonly points = input.required<NutritionTrendPoint[]>();
    public readonly dailyGoal = input.required<number>();
    public readonly nutrientGoals = input.required<NutritionTrendGoals>();
    public readonly insight = input.required<NutritionTrendInsight>();
    public readonly isToday = input.required<boolean>();

    public readonly blockToggle = output();
    public readonly details = output();
}
