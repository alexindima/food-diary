import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideAdminTranslateTesting } from '../../../testing/admin-translate-testing';
import { ADMIN_TABLE_USER, adminTableInstant, createAdminLocalTable } from './admin-data-table';

type Entry = { name: string; total?: number | null; at?: string };

const ENTRIES: readonly Entry[] = [
    { name: 'Model 10', total: 10, at: '2026-12-03T00:15:00+04:00' },
    { name: 'Missing total' },
    { name: 'Model 2', total: 2, at: '2026-12-02T21:15:00Z' },
    { name: 'Model 5', total: 2, at: '2026-12-03T02:15:00+04:00' },
    { name: 'Unavailable', total: null, at: 'invalid' },
];

const DATES_IN_ORDER = 3;
const END_OF_MODEL_NAMES = 4;

const owner = signal<string | null>('first');

function setup(id: string, onSort = vi.fn()): ReturnType<typeof createAdminLocalTable<Entry>> {
    return TestBed.runInInjectionContext(() =>
        createAdminLocalTable<Entry>(
            id,
            'Results',
            [
                ['name', 'Name', 'name'],
                ['total', 'Total', 'total', 'desc'],
                ['at', 'Date', (row): number | null => adminTableInstant(row.at)],
                ['actions', 'Actions'],
            ],
            onSort,
        ),
    );
}

describe('admin data table', () => {
    beforeEach(() => {
        localStorage.clear();
        owner.set('first');
        TestBed.configureTestingModule({
            providers: [provideAdminTranslateTesting(), { provide: ADMIN_TABLE_USER, useValue: owner }],
        });
    });

    it('sorts before a caller slices the rows and leaves missing values at the end in both directions', () => {
        const onSort = vi.fn();
        const table = setup('totals', onSort);
        expect(table.rows(ENTRIES)).toBe(ENTRIES);

        table.select('total-desc');
        expect(
            table
                .rows(ENTRIES)
                .slice(0, 2)
                .map(row => row.name),
        ).toEqual(['Model 10', 'Model 2']);
        table.select('total-asc');
        expect(table.rows(ENTRIES).map(row => row.name)).toEqual(['Model 2', 'Model 5', 'Model 10', 'Missing total', 'Unavailable']);
        expect(onSort).toHaveBeenCalledTimes(2);
        expect(ENTRIES[1].name).toBe('Missing total');
    });

    it('sorts names naturally and compares UTC instants across offsets', () => {
        const table = setup('dates');
        vi.spyOn(TestBed.inject(TranslateService), 'getCurrentLang').mockReturnValue(null);
        table.select('name-asc');
        expect(
            table
                .rows(ENTRIES)
                .slice(1, END_OF_MODEL_NAMES)
                .map(row => row.name),
        ).toEqual(['Model 2', 'Model 5', 'Model 10']);
        table.select('at-asc');
        expect(
            table
                .rows(ENTRIES)
                .slice(0, DATES_IN_ORDER)
                .map(row => row.name),
        ).toEqual(['Model 10', 'Model 2', 'Model 5']);
    });

    it('restores the column order and sort for each administrator and table', () => {
        localStorage.setItem(
            'fooddiary-admin.totals.table.v1.first',
            JSON.stringify({
                columns: [
                    { id: 'at', visible: true },
                    { id: 'total', visible: false },
                ],
                sort: 'at-asc',
            }),
        );
        const table = setup('totals');
        expect(table.columns().map(column => column.id)).toEqual(['at', 'name', 'actions']);
        expect(table.sort()).toBe('at-asc');
        expect(setup('different-table').sort()).toBeUndefined();

        owner.set('second');
        expect(table.columns().map(column => column.id)).toEqual(['name', 'total', 'at', 'actions']);
        expect(table.sort()).toBeUndefined();
        table.select('total-desc');
        owner.set('first');
        expect(table.sort()).toBe('at-asc');
    });
});
