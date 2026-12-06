import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiActivateDirective } from 'fd-ui-kit';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';

import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import type { AdminUser } from '../models/admin-user.models';

@Component({
    selector: 'fd-admin-users-table',
    imports: [FdUiActivateDirective, AdminUtcDateTimePipe, FdUiPaginationComponent, TranslatePipe],
    templateUrl: './admin-users-table.html',
    styleUrl: './admin-users.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminUsersTableComponent {
    public readonly users = input.required<AdminUser[]>();
    public readonly totalItems = input.required<number>();
    public readonly page = model.required<number>();
    public readonly pageSize = input.required<number>();
    public readonly totalPages = input.required<number>();

    public readonly details = output<AdminUser>();
}
