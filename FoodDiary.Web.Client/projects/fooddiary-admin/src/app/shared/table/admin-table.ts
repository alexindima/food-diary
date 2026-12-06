import { DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { ActivatedRoute, Router } from '@angular/router';
import {
    FdUiDialogService,
    FdUiTableColumnsDialogComponent,
    type FdUiTableColumnsDialogData,
    type FdUiTableColumnSetting,
    type FdUiTableSortDirection,
} from 'fd-ui-kit';
import { finalize } from 'rxjs';

export type AdminTableColumn<Sort extends string> = {
    label: string;
    required?: boolean;
    sorts?: readonly [initial: Sort, alternate: Sort];
};

export type AdminTableDefinition<Id extends string, Sort extends string> = {
    id: string;
    title: string;
    columns: Readonly<Record<Id, AdminTableColumn<Sort>>>;
    defaults: ReadonlyArray<FdUiTableColumnSetting<Id>>;
    defaultSort: Sort;
    parseSort: (value: unknown) => Sort | undefined;
};

type SortHeader<Sort extends string> = { direction: FdUiTableSortDirection | null; next: Sort };

export function visibleAdminTableColumns<Id extends string, Sort extends string>(
    definitions: AdminTableDefinition<Id, Sort>['columns'],
    layout: ReadonlyArray<FdUiTableColumnSetting<Id>>,
    sort: Sort,
): Array<{ id: Id; label: string; sort: SortHeader<Sort> | undefined }> {
    return layout
        .filter(column => column.visible)
        .map(({ id }) => {
            const { label, sorts } = definitions[id];
            return { id, label, sort: sorts === undefined ? undefined : sortHeader(sorts, sort) };
        });
}

function sortHeader<Sort extends string>(sorts: readonly [Sort, Sort], sort: Sort): SortHeader<Sort> {
    const [first, second] = sorts;
    const direction = sort !== first && sort !== second ? null : sort.endsWith('-asc') ? 'ascending' : 'descending';
    return { direction, next: sort === first ? second : first };
}

export function createAdminTableColumnsDialog<Id extends string>(
    table: Pick<AdminTableDefinition<Id, string>, 'title' | 'columns' | 'defaults'>,
    preferences: {
        columns: () => ReadonlyArray<FdUiTableColumnSetting<Id>>;
        saveColumns: (columns: ReadonlyArray<FdUiTableColumnSetting<Id>>) => void;
    },
): () => void {
    const destroyRef = inject(DestroyRef);
    const dialogs = inject(FdUiDialogService);
    return () => {
        const dialog = dialogs.open<
            FdUiTableColumnsDialogComponent<Id>,
            FdUiTableColumnsDialogData<Id>,
            ReadonlyArray<FdUiTableColumnSetting<Id>>
        >(FdUiTableColumnsDialogComponent, {
            size: 'sm',
            data: { title: table.title, definitions: table.columns, columns: preferences.columns(), defaults: table.defaults },
        });
        const unregister = destroyRef.onDestroy(() => {
            dialog.close();
        });
        dialog
            .afterClosed()
            .pipe(takeUntilDestroyed(destroyRef), finalize(unregister))
            .subscribe(columns => {
                if (columns !== undefined) {
                    preferences.saveColumns(columns);
                }
            });
    };
}

export async function applyAdminTableSortAsync<Sort extends string>(
    router: Router,
    route: ActivatedRoute,
    sort: Sort,
    save: (sort: Sort) => void,
): Promise<void> {
    const applied = await router.navigate([], {
        relativeTo: route,
        queryParamsHandling: 'merge',
        queryParams: { sort, page: null },
    });
    if (applied && route.snapshot.queryParamMap.get('sort') === sort) {
        save(sort);
    }
}
