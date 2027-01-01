import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardHeaderDirective } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';

@Component({
    selector: 'fd-dashboard-tdee-skeleton',
    imports: [FdUiCardHeaderDirective, SkeletonComponent, TranslatePipe],
    templateUrl: './dashboard-tdee-skeleton.html',
    styleUrl: './dashboard-tdee-skeleton.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardTdeeSkeletonComponent {
    public readonly setup = input.required<boolean>();
}
