import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';

import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import { adminLoginLabelKey } from '../lib/admin-login-label';
import type { AdminUserLoginEvent } from '../models/admin-user.models';

@Component({
    selector: 'fd-admin-login-activity-section',
    imports: [TranslatePipe, RouterLink, AdminUtcDateTimePipe, FdUiPaginationComponent],
    templateUrl: './admin-login-activity-section.html',
    styleUrl: './admin-users.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminLoginActivitySectionComponent {
    protected readonly adminLoginLabelKey = adminLoginLabelKey;
    public readonly isLoading = input.required<boolean>();
    public readonly totalItems = input.required<number>();
    public readonly events = input.required<AdminUserLoginEvent[]>();
    public readonly page = model.required<number>();
    public readonly pageSize = input.required<number>();
    public readonly totalPages = input.required<number>();
}
