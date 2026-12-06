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

export type AdminUsersColumnId = 'account' | 'username' | 'roles' | 'lastLogin' | 'lastActive' | 'confirmed' | 'registered';
export type AdminUsersColumnSetting = { id: AdminUsersColumnId; visible: boolean };

type AdminUsersColumnDefinition = {
    label: string;
    sort?: readonly [first: AdminUsersSort, second: AdminUsersSort];
};

export const ADMIN_USERS_COLUMNS: Readonly<Record<AdminUsersColumnId, AdminUsersColumnDefinition>> = {
    account: { label: 'ADMIN_USER.ACCOUNT', sort: ['email-asc', 'email-desc'] },
    username: { label: 'ADMIN_USER.LIST.USERNAME' },
    roles: { label: 'ADMIN_USER.LIST.ROLES' },
    lastLogin: { label: 'ADMIN_USER.LIST.LAST_LOGIN', sort: ['last-login-desc', 'last-login-asc'] },
    lastActive: { label: 'ADMIN_USER.LAST_ACTIVE', sort: ['last-active-desc', 'last-active-asc'] },
    confirmed: { label: 'ADMIN_USER.CONFIRMED' },
    registered: { label: 'ADMIN_COMMON.REGISTERED', sort: ['registered-desc', 'registered-asc'] },
};

const COLUMN_IDS: readonly AdminUsersColumnId[] = ['account', 'username', 'roles', 'lastLogin', 'lastActive', 'confirmed', 'registered'];

export const DEFAULT_ADMIN_USERS_COLUMNS: readonly AdminUsersColumnSetting[] = COLUMN_IDS.map(id => ({ id, visible: true }));

export function parseAdminUsersSort(value: unknown): AdminUsersSort | undefined {
    return SORT_ORDERS.find(order => order === value);
}

export function parseAdminUsersColumn(value: unknown): AdminUsersColumnId | undefined {
    return COLUMN_IDS.find(id => id === value);
}
