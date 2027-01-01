import { ChangeDetectionStrategy, Component } from '@angular/core';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-dashboard-fasting-skeleton',
    imports: [SkeletonComponent],
    templateUrl: './dashboard-fasting-skeleton.html',
    styleUrl: './dashboard-fasting-skeleton.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardFastingSkeletonComponent {}
