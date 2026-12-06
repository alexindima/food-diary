import { ChangeDetectionStrategy, Component, computed, input, model, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiTableSortHeaderComponent } from 'fd-ui-kit';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';

import { visibleAdminTableColumns } from '../../../shared/table/admin-table';
import {
    ADMIN_LOGIN_ACTIVITY_TABLE,
    type AdminLoginEventColumnSetting,
    type AdminLoginEventSort,
} from '../models/admin-login-activity-table.models';
import type { AdminUserLoginEvent } from '../models/admin-user.models';
import { AdminLoginActivityCellComponent } from './admin-login-activity-cell';

@Component({
    selector: 'fd-admin-login-activity-section',
    imports: [TranslatePipe, AdminLoginActivityCellComponent, FdUiPaginationComponent, FdUiTableSortHeaderComponent],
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
    public readonly columns = input.required<readonly AdminLoginEventColumnSetting[]>();
    public readonly sort = input.required<AdminLoginEventSort>();
    public readonly sortSelected = output<AdminLoginEventSort>();

    protected readonly visibleColumns = computed(() =>
        visibleAdminTableColumns(ADMIN_LOGIN_ACTIVITY_TABLE.columns, this.columns(), this.sort()),
    );
}
