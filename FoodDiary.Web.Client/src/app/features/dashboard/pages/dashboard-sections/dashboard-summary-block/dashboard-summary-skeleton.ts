import { ChangeDetectionStrategy, Component } from '@angular/core';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-dashboard-summary-skeleton',
    imports: [SkeletonComponent],
    templateUrl: './dashboard-summary-skeleton.html',
    styleUrls: ['../../../../../components/shared/day-nutrition-summary/day-nutrition-summary.scss', './dashboard-summary-skeleton.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardSummarySkeletonComponent {}
