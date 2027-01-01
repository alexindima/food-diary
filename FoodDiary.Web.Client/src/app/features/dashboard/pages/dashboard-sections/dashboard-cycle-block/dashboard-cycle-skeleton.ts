import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardTitleDirective, FdUiEmptyStateComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-dashboard-cycle-skeleton',
    imports: [FdUiEmptyStateComponent, FdUiCardTitleDirective, SkeletonComponent, TranslatePipe],
    templateUrl: './dashboard-cycle-skeleton.html',
    styleUrl: './dashboard-cycle-skeleton.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardCycleSkeletonComponent {}
