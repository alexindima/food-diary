import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FdUiCardFooterDirective } from 'fd-ui-kit/card/fd-ui-card-footer.directive';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-dashboard-hydration-skeleton',
    imports: [FdUiCardFooterDirective, SkeletonComponent],
    templateUrl: './dashboard-hydration-skeleton.html',
    styleUrl: './dashboard-hydration-skeleton.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardHydrationSkeletonComponent {}
