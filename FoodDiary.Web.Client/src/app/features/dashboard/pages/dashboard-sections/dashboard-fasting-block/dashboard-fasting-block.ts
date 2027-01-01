import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { FastingPanoramaComponent } from '../../../../../components/shared/fasting-panorama/fasting-panorama';
import { DashboardCardShellComponent } from '../../../components/dashboard-card-shell/dashboard-card-shell';
import { DashboardFastingCardComponent } from '../../../components/dashboard-fasting-card/dashboard-fasting-card';
import { DashboardBlockContentDirective } from '../../dashboard-lib/dashboard-block-host.directive';
import type { DashboardBlockState, DashboardFastingSession } from '../../dashboard-lib/dashboard-view.types';
import { DashboardBlockComponent } from '../dashboard-block/dashboard-block';
import { DashboardFastingSkeletonComponent } from './dashboard-fasting-skeleton';

@Component({
    selector: 'fd-dashboard-fasting-block',
    imports: [
        DashboardBlockContentDirective,
        DashboardBlockComponent,
        DashboardFastingSkeletonComponent,
        DashboardCardShellComponent,
        DashboardFastingCardComponent,
        FastingPanoramaComponent,
    ],
    templateUrl: './dashboard-fasting-block.html',
    styleUrl: '../../dashboard.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardFastingBlockComponent {
    public readonly shouldRender = input.required<boolean>();
    public readonly state = input.required<DashboardBlockState>();
    public readonly isEditingLayout = input.required<boolean>();
    public readonly timeZone = input<string>();
    public readonly session = input.required<DashboardFastingSession>();

    public readonly blockClick = output();
    public readonly refresh = output();
}
