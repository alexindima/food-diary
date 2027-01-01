import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardHeaderDirective } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-dashboard-measurement-skeleton',
    imports: [FdUiCardHeaderDirective, SkeletonComponent, TranslatePipe],
    templateUrl: './dashboard-measurement-skeleton.html',
    styleUrl: './dashboard-measurement-skeleton.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardMeasurementSkeletonComponent {
    public readonly emptyStateKey = input.required<string>();
}
