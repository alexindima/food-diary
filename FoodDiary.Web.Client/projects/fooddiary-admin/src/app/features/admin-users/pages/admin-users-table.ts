import { ChangeDetectionStrategy, Component, computed, input, model, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiActivateDirective, FdUiButtonComponent } from 'fd-ui-kit';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';

import type { AdminUser } from '../models/admin-user.models';
import { ADMIN_USERS_COLUMNS, type AdminUsersColumnSetting, type AdminUsersSort } from '../models/admin-users-table.models';
import { AdminUsersTableCellComponent } from './admin-users-table-cell';

@Component({
    selector: 'fd-admin-users-table',
    imports: [AdminUsersTableCellComponent, FdUiActivateDirective, FdUiButtonComponent, FdUiPaginationComponent, TranslatePipe],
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
    public readonly columns = input.required<readonly AdminUsersColumnSetting[]>();
    public readonly sort = input.required<AdminUsersSort>();

    public readonly details = output<AdminUser>();
    public readonly sortSelected = output<AdminUsersSort>();

    protected readonly visibleColumns = computed(() => {
        const sort = this.sort();
        return this.columns()
            .filter(column => column.visible)
            .map(({ id }) => {
                const { label, sort: options } = ADMIN_USERS_COLUMNS[id];
                if (options === undefined) {
                    return { id, label, direction: null, icon: undefined, nextSort: undefined };
                }
                const [first, second] = options;
                const selected = sort === first || sort === second;
                const ascending = sort.endsWith('-asc');
                return {
                    id,
                    label,
                    direction: selected ? (ascending ? 'ascending' : 'descending') : null,
                    icon: selected ? (ascending ? 'arrow_upward' : 'arrow_downward') : 'unfold_more',
                    nextSort: sort === first ? second : first,
                };
            });
    });
}
