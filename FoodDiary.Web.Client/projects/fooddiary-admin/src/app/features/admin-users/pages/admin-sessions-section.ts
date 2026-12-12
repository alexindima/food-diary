import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';

import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import { type AdminDataTable, AdminDataTableComponent } from '../../../shared/table/admin-data-table';
import { AdminDataTableRowComponent } from '../../../shared/table/admin-data-table-row';
import type { AdminImpersonationSession } from '../models/admin-user.models';

@Component({
    selector: 'fd-admin-sessions-section',
    imports: [
        AdminDataTableComponent,
        AdminDataTableRowComponent,
        TranslatePipe,
        RouterLink,
        AdminUtcDateTimePipe,
        FdUiPaginationComponent,
    ],
    templateUrl: './admin-sessions-section.html',
    styleUrl: './admin-users.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminSessionsSectionComponent {
    public readonly sessionsTable = input.required<AdminDataTable>();

    public readonly isLoading = input.required<boolean>();
    public readonly totalItems = input.required<number>();
    public readonly sessions = input.required<AdminImpersonationSession[]>();
    public readonly page = model.required<number>();
    public readonly pageSize = input.required<number>();
    public readonly totalPages = input.required<number>();
}
