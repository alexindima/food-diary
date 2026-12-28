import { ChangeDetectionStrategy, Component } from '@angular/core';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-dashboard-meals-skeleton',
    imports: [SkeletonComponent],
    templateUrl: './dashboard-meals-skeleton.html',
    styleUrl: './dashboard-meals-skeleton.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardMealsSkeletonComponent {}
