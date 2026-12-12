import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { computed, inject, linkedSignal, PLATFORM_ID, type Signal } from '@angular/core';
import type { FdUiTableColumnSetting } from 'fd-ui-kit';

import type { AdminTableDefinition } from './admin-table';

type TablePreferences<Id extends string, Sort extends string> = { columns: ReadonlyArray<FdUiTableColumnSetting<Id>>; sort: Sort };

export type AdminTablePreferences<Id extends string, Sort extends string> = {
    columns: Signal<ReadonlyArray<FdUiTableColumnSetting<Id>>>;
    sort: Signal<Sort>;
    saveColumns: (columns: ReadonlyArray<FdUiTableColumnSetting<Id>>) => void;
    saveSort: (sort: Sort) => void;
};

export function createAdminTablePreferences<Id extends string, Sort extends string>(
    table: AdminTableDefinition<Id, Sort>,
    getUserId: () => string | null,
): AdminTablePreferences<Id, Sort> {
    const pageDocument = inject(DOCUMENT);
    const isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
    const key = computed(() => {
        const userId = getUserId();
        return userId === null ? null : `fooddiary-admin.${table.id}.table.v1.${userId}`;
    });
    const settings = linkedSignal(() => {
        const storageKey = key();
        if (storageKey === null || !isBrowser) {
            return { columns: table.defaults, sort: table.defaultSort };
        }
        try {
            const value: unknown = JSON.parse(pageDocument.defaultView?.localStorage.getItem(storageKey) ?? 'null');
            return decodePreferences(value, table);
        } catch {
            return { columns: table.defaults, sort: table.defaultSort };
        }
    });

    function save(preferences: TablePreferences<Id, Sort>): void {
        settings.set(preferences);
        const storageKey = key();
        if (storageKey !== null && isBrowser) {
            try {
                pageDocument.defaultView?.localStorage.setItem(storageKey, JSON.stringify(preferences));
            } catch {
                // Keep the current view usable when browser storage is unavailable.
            }
        }
    }

    return {
        columns: computed(() => settings().columns),
        sort: computed(() => settings().sort),
        saveColumns: (columns): void => {
            save({ ...settings(), columns });
        },
        saveSort: (sort): void => {
            save({ ...settings(), sort });
        },
    };
}

function decodePreferences<Id extends string, Sort extends string>(
    value: unknown,
    table: AdminTableDefinition<Id, Sort>,
): TablePreferences<Id, Sort> {
    if (typeof value !== 'object' || value === null) {
        return { columns: table.defaults, sort: table.defaultSort };
    }
    const columns = 'columns' in value ? restoreColumns(value.columns, table) : table.defaults;
    const sort = 'sort' in value ? table.parseSort(value.sort) : undefined;
    return { columns, sort: sort ?? table.defaultSort };
}

function restoreColumns<Id extends string>(
    value: unknown,
    table: Pick<AdminTableDefinition<Id, string>, 'columns' | 'defaults'>,
): ReadonlyArray<FdUiTableColumnSetting<Id>> {
    if (!Array.isArray(value)) {
        return table.defaults;
    }
    const restored = new Map<Id, FdUiTableColumnSetting<Id>>();
    const items: readonly unknown[] = value;
    for (const item of items) {
        const column = decodeColumn(item, table);
        if (column !== undefined && !restored.has(column.id)) {
            restored.set(column.id, column);
        }
    }
    return [...restored.values(), ...table.defaults.filter(column => !restored.has(column.id))];
}

function decodeColumn<Id extends string>(
    value: unknown,
    table: Pick<AdminTableDefinition<Id, string>, 'columns' | 'defaults'>,
): FdUiTableColumnSetting<Id> | undefined {
    if (typeof value !== 'object' || value === null || !('id' in value) || !('visible' in value) || typeof value.visible !== 'boolean') {
        return undefined;
    }
    const id = table.defaults.find(column => column.id === value.id)?.id;
    return id === undefined ? undefined : { id, visible: table.columns[id].required === true || value.visible };
}
