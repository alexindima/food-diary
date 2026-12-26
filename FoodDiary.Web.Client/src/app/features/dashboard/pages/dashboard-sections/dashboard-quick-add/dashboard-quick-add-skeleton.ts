import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import { AuthService } from '../../../../../services/auth.service';

@Component({
    selector: 'fd-dashboard-quick-add-skeleton',
    imports: [SkeletonComponent],
    templateUrl: './dashboard-quick-add-skeleton.html',
    styleUrl: './dashboard-quick-add-skeleton.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardQuickAddSkeletonComponent {
    protected readonly isPremium = inject(AuthService).isPremium;
}
