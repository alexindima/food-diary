import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import type { AiInputBarResult } from '../../../../../components/shared/ai-input-bar/ai-input-bar.types';
import { MealTimelineComponent } from '../../../components/meal-timeline/meal-timeline';
import { DashboardBlockContentDirective } from '../../dashboard-lib/dashboard-block-host.directive';
import type { DashboardBlockState, DashboardMealPreviewEntry, DashboardMealsPreviewState } from '../../dashboard-lib/dashboard-view.types';
import { DashboardBlockComponent } from '../dashboard-block/dashboard-block';
import { DashboardMealsSkeletonComponent } from './dashboard-meals-skeleton';

@Component({
    selector: 'fd-dashboard-meals-block',
    imports: [DashboardBlockContentDirective, DashboardBlockComponent, DashboardMealsSkeletonComponent, MealTimelineComponent],
    templateUrl: './dashboard-meals-block.html',
    styleUrl: '../../dashboard.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardMealsBlockComponent {
    public readonly shouldRender = input.required<boolean>();
    public readonly state = input.required<DashboardBlockState>();
    public readonly entries = input.required<DashboardMealPreviewEntry[]>();
    public readonly previewState = input.required<DashboardMealsPreviewState>();
    public readonly isAiMealSaving = input(false);
    public readonly aiMealClearToken = input(0);
    public readonly favoriteLoadingIds = input<ReadonlySet<string>>(new Set());
    public readonly favoriteToggle = output<{ id: string }>();

    public readonly blockToggle = output();
    public readonly viewAll = output();
    public readonly add = output<string | null | undefined>();
    public readonly aiMealCreateRequested = output<AiInputBarResult>();
    public readonly open = output<{ id: string }>();
}
