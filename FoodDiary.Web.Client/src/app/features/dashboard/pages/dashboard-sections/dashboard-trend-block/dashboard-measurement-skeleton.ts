import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-dashboard-measurement-skeleton',
    imports: [SkeletonComponent, TranslatePipe],
    templateUrl: './dashboard-measurement-skeleton.html',
    styleUrl: './dashboard-measurement-skeleton.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardMeasurementSkeletonComponent {
    public readonly emptyStateKey = input.required<string>();
}
