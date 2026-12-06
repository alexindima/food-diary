import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, linkedSignal, PLATFORM_ID } from '@angular/core';

import { AdminAuthService } from '../../admin-auth/contracts/admin-session';
import {
    type AdminUsersColumnId,
    type AdminUsersColumnSetting,
    type AdminUsersSort,
    DEFAULT_ADMIN_USERS_COLUMNS,
    DEFAULT_ADMIN_USERS_SORT,
    parseAdminUsersColumn,
    parseAdminUsersSort,
} from '../models/admin-users-table.models';

type TablePreferences = { columns: readonly AdminUsersColumnSetting[]; sort: AdminUsersSort };
const DEFAULTS: TablePreferences = { columns: DEFAULT_ADMIN_USERS_COLUMNS, sort: DEFAULT_ADMIN_USERS_SORT };

// eslint-disable-next-line @angular-eslint/use-injectable-provided-in -- The Accounts page owns the live preferences.
@Injectable()
export class AdminUsersTablePreferences {
    private readonly document = inject(DOCUMENT);
    private readonly auth = inject(AdminAuthService);
    private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
    private readonly key = computed(() => {
        const userId = this.auth.getUserId();
        return userId === null ? null : `fooddiary-admin.accounts.table.v1.${userId}`;
    });
    private readonly settings = linkedSignal(() => this.restore());

    public readonly columns = computed(() => this.settings().columns);
    public readonly sort = computed(() => this.settings().sort);

    public saveColumns(columns: readonly AdminUsersColumnSetting[]): void {
        this.save({ ...this.settings(), columns });
    }

    public saveSort(sort: AdminUsersSort): void {
        this.save({ ...this.settings(), sort });
    }

    private restore(): TablePreferences {
        const key = this.key();
        if (key === null || !this.isBrowser) {
            return DEFAULTS;
        }
        try {
            const saved = this.document.defaultView?.localStorage.getItem(key);
            return decodePreferences(JSON.parse(saved ?? 'null'));
        } catch {
            return DEFAULTS;
        }
    }

    private save(settings: TablePreferences): void {
        this.settings.set(settings);
        const key = this.key();
        if (key !== null && this.isBrowser) {
            try {
                this.document.defaultView?.localStorage.setItem(key, JSON.stringify(settings));
            } catch {
                // The current view can still use the preferences when storage is unavailable.
            }
        }
    }
}

function decodePreferences(value: unknown): TablePreferences {
    if (typeof value !== 'object' || value === null) {
        return DEFAULTS;
    }
    const columns = 'columns' in value ? restoreColumns(value.columns) : DEFAULT_ADMIN_USERS_COLUMNS;
    const sort = 'sort' in value ? parseAdminUsersSort(value.sort) : undefined;
    return { columns, sort: sort ?? DEFAULT_ADMIN_USERS_SORT };
}

function restoreColumns(value: unknown): readonly AdminUsersColumnSetting[] {
    if (!Array.isArray(value)) {
        return DEFAULT_ADMIN_USERS_COLUMNS;
    }
    const restored = new Map<AdminUsersColumnId, AdminUsersColumnSetting>();
    const items: readonly unknown[] = value;
    for (const item of items) {
        const column = decodeColumn(item);
        if (column !== undefined && !restored.has(column.id)) {
            restored.set(column.id, column);
        }
    }
    return [...restored.values(), ...DEFAULT_ADMIN_USERS_COLUMNS.filter(column => !restored.has(column.id))];
}

function decodeColumn(value: unknown): AdminUsersColumnSetting | undefined {
    if (typeof value !== 'object' || value === null || !('id' in value) || !('visible' in value) || typeof value.visible !== 'boolean') {
        return undefined;
    }
    const id = parseAdminUsersColumn(value.id);
    return id === undefined ? undefined : { id, visible: id === 'account' || value.visible };
}
