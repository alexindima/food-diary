import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, InjectionToken, input, type TemplateRef } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiTableSortHeaderComponent } from 'fd-ui-kit';

import {
    type AdminTableColumn,
    type AdminTableDefinition,
    applyAdminTableSortAsync,
    createAdminTableColumnsDialog,
    visibleAdminTableColumns,
} from './admin-table';
import { createAdminTablePreferences } from './admin-table-preferences';

export type AdminTableValue = string | number | boolean | null | undefined;
type Order = 'asc' | 'desc';
type Column = readonly [id: string, label: string, first?: Order];
type ScalarKey<Row> = { [Key in keyof Row]-?: Row[Key] extends AdminTableValue ? Key : never }[keyof Row];
type RowValue<Row> = ScalarKey<Row> | ((row: Row) => AdminTableValue);
type LocalColumn<Row> = readonly [id: string, label: string, value?: RowValue<Row>, first?: Order];
type ColumnView = ReturnType<typeof visibleAdminTableColumns<string, string>>[number];
type AdminTableOwner = () => string | null;
type SortInteraction = {
    select: (sort: string, save: (sort: string) => void) => void;
    fromRoute?: () => string | undefined;
};

export const ADMIN_TABLE_USER = new InjectionToken<AdminTableOwner>('Admin table settings owner', {
    factory: (): AdminTableOwner => (): null => null,
});

export type AdminDataTable = {
    title: string;
    columns: () => readonly ColumnView[];
    sort: () => string | undefined;
    select: (sort: string) => void;
    open: () => void;
};

export function adminTableQuery<Query extends object>(table: AdminDataTable, query: Query): Query & { sort?: string } {
    const sort = table.sort();
    return sort === undefined ? query : { ...query, sort };
}

export function createAdminDataTable(id: string, title: string, fields: readonly Column[], sortChanged?: () => void): AdminDataTable {
    return createTable(id, title, fields, {
        select: (sort, save): void => {
            save(sort);
            sortChanged?.();
        },
    });
}

export function createAdminRoutedTable(
    id: string,
    title: string,
    fields: readonly Column[],
    routeSort: () => string | undefined,
): AdminDataTable {
    const router = inject(Router);
    const route = inject(ActivatedRoute);
    return createTable(id, title, fields, {
        fromRoute: routeSort,
        select: (sort, save): void => {
            void applyAdminTableSortAsync(router, route, sort, save);
        },
    });
}

function createTable(id: string, title: string, fields: readonly Column[], interaction: SortInteraction): AdminDataTable {
    const columns = Object.fromEntries(
        fields.map(([key, label, first], index) => [
            key,
            { label, required: index === 0, sorts: columnOrders(key, first) } satisfies AdminTableColumn<string>,
        ]),
    );
    const defaults = fields.map(([key]) => ({ id: key, visible: true }));
    const orders = Object.values(columns).flatMap(column => column.sorts ?? []);
    const table: AdminTableDefinition<string, string> = {
        id,
        title,
        columns,
        defaults,
        defaultSort: '',
        parseSort: value => orders.find(order => order === value),
    };
    const preferences = createAdminTablePreferences(table, inject(ADMIN_TABLE_USER));
    const activeSort = computed(() => table.parseSort(interaction.fromRoute?.()) ?? preferences.sort());
    return {
        title,
        columns: computed(() => visibleAdminTableColumns(columns, preferences.columns(), activeSort())),
        sort: computed(() => {
            const value = activeSort();
            return value === '' ? undefined : value;
        }),
        select: (sort): void => {
            interaction.select(sort, preferences.saveSort);
        },
        open: createAdminTableColumnsDialog(table, preferences),
    };
}

function columnOrders(key: string, first: Order | undefined): readonly [string, string] | undefined {
    return first === undefined ? undefined : [`${key}-${first}`, `${key}-${first === 'asc' ? 'desc' : 'asc'}`];
}

export function createAdminLocalTable<Row>(
    id: string,
    title: string,
    fields: ReadonlyArray<LocalColumn<Row>>,
    sortChanged?: () => void,
): AdminDataTable & { rows: (rows: readonly Row[]) => readonly Row[] } {
    const translate = inject(TranslateService);
    const table = createAdminDataTable(
        id,
        title,
        fields.map(([key, label, value, first = 'asc']) => [key, label, value === undefined ? undefined : first]),
        sortChanged,
    );
    const readers = new Map(fields.map(([key, , value]) => [key, value]));
    return {
        ...table,
        rows: (rows): readonly Row[] => {
            const sort = table.sort();
            const value = sort === undefined ? undefined : readers.get(sort.slice(0, sort.lastIndexOf('-')));
            if (value === undefined) {
                return rows;
            }
            const collator = new Intl.Collator(translate.getCurrentLang() ?? 'en', { numeric: true, sensitivity: 'base' });
            const direction = sort?.endsWith('-asc') === true ? 1 : -1;
            const read = typeof value === 'function' ? value : (row: Row): AdminTableValue => scalarTableValue(row[value]);
            return [...rows].sort((left, right) => compareTableValues(read(left), read(right), direction, collator));
        },
    };
}

function scalarTableValue(value: unknown): AdminTableValue {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === undefined) {
        return value;
    }
    return null;
}

function compareTableValues(left: AdminTableValue, right: AdminTableValue, direction: number, collator: Intl.Collator): number {
    if (left === null || left === undefined) {
        return right === null || right === undefined ? 0 : 1;
    }
    if (right === null || right === undefined) {
        return -1;
    }
    if (typeof left === 'number' && typeof right === 'number') {
        return (left - right) * direction;
    }
    return collator.compare(String(left), String(right)) * direction;
}

export function adminTableInstant(value: string | null | undefined): number | null {
    const time = Date.parse(value ?? '');
    return Number.isFinite(time) ? time : null;
}

@Component({
    selector: 'table[fdAdminDataTable]',
    imports: [FdUiButtonComponent, FdUiTableSortHeaderComponent, TranslatePipe],
    templateUrl: './admin-data-table.html',
    styleUrl: './admin-data-table.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminDataTableComponent {
    public readonly table = input.required<AdminDataTable>({ alias: 'fdAdminDataTable' });
}

@Component({
    selector: 'tr[fdAdminTableRow]',
    imports: [NgTemplateOutlet],
    templateUrl: './admin-data-table-row.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminDataTableRowComponent {
    public readonly columns = input.required<readonly ColumnView[]>({ alias: 'fdAdminTableRow' });
    public readonly cells = input.required<Readonly<Record<string, TemplateRef<unknown>>>>();
}
