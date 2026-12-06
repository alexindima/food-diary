import type { FdUiTableColumnSetting } from 'fd-ui-kit';

import type { AdminTableDefinition } from '../../../shared/table/admin-table';

const SORTS = [
    'logged-in-desc',
    'logged-in-asc',
    'email-asc',
    'email-desc',
    'provider-asc',
    'provider-desc',
    'device-asc',
    'device-desc',
] as const;

export type AdminLoginEventSort = (typeof SORTS)[number];
export type AdminLoginEventColumn = 'loggedIn' | 'user' | 'provider' | 'device' | 'browser' | 'os' | 'ip';
export type AdminLoginEventColumnSetting = FdUiTableColumnSetting<AdminLoginEventColumn>;

export function parseLoginEventSort(value: unknown): AdminLoginEventSort | undefined {
    return SORTS.find(sort => sort === value);
}

const COLUMN_IDS: readonly AdminLoginEventColumn[] = ['loggedIn', 'user', 'provider', 'device', 'browser', 'os', 'ip'];

export const ADMIN_LOGIN_ACTIVITY_TABLE: AdminTableDefinition<AdminLoginEventColumn, AdminLoginEventSort> = {
    id: 'login-activity',
    title: 'ADMIN_USER.LOGIN.COLUMN_SETTINGS',
    columns: {
        loggedIn: { label: 'ADMIN_USER.LOGIN.TIMESTAMP', sorts: ['logged-in-desc', 'logged-in-asc'] },
        user: { label: 'ADMIN_COMMON.USER', required: true, sorts: ['email-asc', 'email-desc'] },
        provider: { label: 'ADMIN_USER.LOGIN.PROVIDER', sorts: ['provider-asc', 'provider-desc'] },
        device: { label: 'ADMIN_USER.LOGIN.DEVICE', sorts: ['device-asc', 'device-desc'] },
        browser: { label: 'ADMIN_USER.LOGIN.BROWSER' },
        os: { label: 'ADMIN_USER.LOGIN.OS' },
        ip: { label: 'ADMIN_USER.LOGIN.IP' },
    },
    defaults: COLUMN_IDS.map(id => ({ id, visible: true })),
    defaultSort: 'logged-in-desc',
    parseSort: parseLoginEventSort,
};
