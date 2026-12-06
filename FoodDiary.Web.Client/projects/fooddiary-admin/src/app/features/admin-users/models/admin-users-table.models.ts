import type { FdUiTableColumnSetting } from 'fd-ui-kit';

import type { AdminTableDefinition } from '../../../shared/table/admin-table';

const SORT_ORDERS = [
    'email-asc',
    'email-desc',
    'registered-desc',
    'registered-asc',
    'last-login-desc',
    'last-login-asc',
    'last-active-desc',
    'last-active-asc',
] as const;

export type AdminUsersSort = (typeof SORT_ORDERS)[number];
export const DEFAULT_ADMIN_USERS_SORT: AdminUsersSort = 'registered-desc';

export type AdminUsersColumnId = 'account' | 'username' | 'roles' | 'premium' | 'lastLogin' | 'lastActive' | 'confirmed' | 'registered';
export type AdminUsersColumnSetting = FdUiTableColumnSetting<AdminUsersColumnId>;

const COLUMNS: AdminTableDefinition<AdminUsersColumnId, AdminUsersSort>['columns'] = {
    account: { label: 'ADMIN_USER.ACCOUNT', required: true, sorts: ['email-asc', 'email-desc'] },
    username: { label: 'ADMIN_USER.LIST.USERNAME' },
    roles: { label: 'ADMIN_USER.LIST.ROLES' },
    premium: { label: 'ADMIN_USER.PREMIUM.TITLE' },
    lastLogin: { label: 'ADMIN_USER.LIST.LAST_LOGIN', sorts: ['last-login-desc', 'last-login-asc'] },
    lastActive: { label: 'ADMIN_USER.LAST_ACTIVE', sorts: ['last-active-desc', 'last-active-asc'] },
    confirmed: { label: 'ADMIN_USER.CONFIRMED' },
    registered: { label: 'ADMIN_COMMON.REGISTERED', sorts: ['registered-desc', 'registered-asc'] },
};

const COLUMN_IDS: readonly AdminUsersColumnId[] = [
    'account',
    'username',
    'roles',
    'premium',
    'lastLogin',
    'lastActive',
    'confirmed',
    'registered',
];

export const DEFAULT_ADMIN_USERS_COLUMNS: readonly AdminUsersColumnSetting[] = COLUMN_IDS.map(id => ({ id, visible: true }));

export function parseAdminUsersSort(value: unknown): AdminUsersSort | undefined {
    return SORT_ORDERS.find(order => order === value);
}

export const ADMIN_USERS_TABLE: AdminTableDefinition<AdminUsersColumnId, AdminUsersSort> = {
    id: 'accounts',
    title: 'ADMIN_USER.TABLE_SETTINGS.TITLE',
    columns: COLUMNS,
    defaults: DEFAULT_ADMIN_USERS_COLUMNS,
    defaultSort: DEFAULT_ADMIN_USERS_SORT,
    parseSort: parseAdminUsersSort,
};
