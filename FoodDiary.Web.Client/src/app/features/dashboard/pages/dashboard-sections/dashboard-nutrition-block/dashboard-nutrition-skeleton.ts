import { ChangeDetectionStrategy, Component } from '@angular/core';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-dashboard-nutrition-skeleton',
    imports: [SkeletonComponent],
    templateUrl: './dashboard-nutrition-skeleton.html',
    styleUrl: './dashboard-nutrition-skeleton.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardNutritionSkeletonComponent {}
