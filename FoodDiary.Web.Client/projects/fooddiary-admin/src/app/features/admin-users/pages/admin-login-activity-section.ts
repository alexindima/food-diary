import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';

import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import type { AdminUserLoginEvent } from '../models/admin-user.models';

@Component({
    selector: 'fd-admin-login-activity-section',
    imports: [RouterLink, AdminUtcDateTimePipe, FdUiPaginationComponent],
    templateUrl: './admin-login-activity-section.html',
    styleUrl: './admin-users.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminLoginActivitySectionComponent {
    public readonly isLoading = input.required<boolean>();
    public readonly totalItems = input.required<number>();
    public readonly events = input.required<AdminUserLoginEvent[]>();
    public readonly page = model.required<number>();
    public readonly pageSize = input.required<number>();
    public readonly totalPages = input.required<number>();
}
