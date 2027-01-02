import { ChangeDetectionStrategy, Component, computed, input, model, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiActivateDirective, FdUiCardSurfaceDirective, FdUiTableSortHeaderComponent } from 'fd-ui-kit';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';

import { visibleAdminTableColumns } from '../../../shared/table/admin-table';
import type { AdminUser } from '../models/admin-user.models';
import { ADMIN_USERS_TABLE, type AdminUsersColumnSetting, type AdminUsersSort } from '../models/admin-users-table.models';
import { AdminUsersTableCellComponent } from './admin-users-table-cell';

@Component({
    selector: 'fd-admin-users-table',
    imports: [AdminUsersTableCellComponent, FdUiActivateDirective, FdUiTableSortHeaderComponent, FdUiPaginationComponent, TranslatePipe],
    templateUrl: './admin-users-table.html',
    styleUrl: './admin-users.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    hostDirectives: [FdUiCardSurfaceDirective],
})
export class AdminUsersTableComponent {
    public readonly users = input.required<AdminUser[]>();
    public readonly totalItems = input.required<number>();
    public readonly page = model.required<number>();
    public readonly pageSize = input.required<number>();
    public readonly totalPages = input.required<number>();
    public readonly columns = input.required<readonly AdminUsersColumnSetting[]>();
    public readonly sort = input.required<AdminUsersSort>();
    public readonly pending = input.required<boolean>();

    public readonly details = output<AdminUser>();
    public readonly sortSelected = output<AdminUsersSort>();

    protected readonly visibleColumns = computed(() => visibleAdminTableColumns(ADMIN_USERS_TABLE.columns, this.columns(), this.sort()));
}
