import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { FdUiCardFooterDirective } from 'fd-ui-kit/card/fd-ui-card-footer.directive';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import type { DashboardBlockId } from '../../dashboard-lib/dashboard-view.types';
import { DashboardMealsSkeletonComponent } from '../dashboard-meals-block/dashboard-meals-skeleton';
import { DashboardNutritionSkeletonComponent } from '../dashboard-nutrition-block/dashboard-nutrition-skeleton';
import { DashboardSummarySkeletonComponent } from '../dashboard-summary-block/dashboard-summary-skeleton';

@Component({
    selector: 'fd-dashboard-block-skeleton',
    imports: [
        FdUiCardFooterDirective,
        SkeletonComponent,
        DashboardSummarySkeletonComponent,
        DashboardMealsSkeletonComponent,
        DashboardNutritionSkeletonComponent,
    ],
    templateUrl: './dashboard-block-skeleton.html',
    styleUrl: './dashboard-block-skeleton.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardBlockSkeletonComponent {
    public readonly kind = input.required<DashboardBlockId>();
}
