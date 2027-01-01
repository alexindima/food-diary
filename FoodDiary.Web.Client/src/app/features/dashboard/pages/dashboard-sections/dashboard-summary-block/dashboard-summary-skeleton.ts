import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FdUiCardHeaderDirective } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-dashboard-summary-skeleton',
    imports: [FdUiCardHeaderDirective, SkeletonComponent],
    templateUrl: './dashboard-summary-skeleton.html',
    styleUrls: ['../../../../../components/shared/day-nutrition-summary/day-nutrition-summary.scss', './dashboard-summary-skeleton.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardSummarySkeletonComponent {}
