import { signal } from '@angular/core';
import { describe, expect, it } from 'vitest';

import { RequestPagedData } from './request-paged-data';

describe('RequestPagedData', () => {
    it('distinguishes a resolved empty page from a different query and ignores stale replies', () => {
        const records = new RequestPagedData<string>();
        const empty = { page: 1, limit: 2, totalPages: 0, totalItems: 0, data: [] };
        const first = records.begin({ queryKey: 'mine' });
        expect(records.hasCurrentData()).toBe(false);
        records.succeed(first, empty);
        const retry = records.begin({ queryKey: 'mine' });
        expect(records.hasCurrentData()).toBe(true);
        const other = records.begin({ queryKey: 'all' });
        expect(records.hasCurrentData()).toBe(false);
        expect(records.succeed(retry, empty)).toBe(false);
        expect(records.hasCurrentData()).toBe(false);
        records.succeed(other, { ...empty, totalPages: 2, totalItems: 3, data: ['Pear', 'Apple'] });
        records.begin({ queryKey: 'all-page-2' });
        expect(records.hasCurrentData()).toBe(false);
        expect(records.totalPages).toBe(2);
    });

    it('never revives rows from a previous query when the replacement is cancelled', () => {
        const records = new RequestPagedData<string>();
        const a = records.begin({ queryKey: 'A' });
        records.succeed(a, { page: 1, limit: 2, totalPages: 1, totalItems: 1, data: ['Pear'] });
        records.cancelPending(records.begin({ queryKey: 'A' }));
        expect(records.items()).toEqual(['Pear']);
        const b = records.begin({ queryKey: 'B' });
        records.cancelPending(a);
        expect(records.isLoading()).toBe(true);
        records.cancelPending(b);
        expect(records.isLoading()).toBe(false);
        expect(records.hasCurrentData()).toBe(false);
        expect(records.items()).toEqual([]);
        expect(records.totalItems).toBe(0);
        expect(records.state().status).toBe('idle');
    });

    it('reports the first page until data arrives and after a failed load clears it', () => {
        const records = new RequestPagedData<string>(signal(false));
        const savedPage = { page: 2, limit: 2, totalPages: 2, totalItems: 3, data: ['Pear'] };

        const initialRequest = records.begin();
        expect(records.isLoading()).toBe(true);
        expect(records.currentPage).toBe(1);
        expect(records.items()).toEqual([]);

        expect(records.succeed(initialRequest, savedPage)).toBe(true);
        expect(records.currentPage).toBe(savedPage.page);
        expect(records.items()).toEqual(savedPage.data);

        const refresh = records.begin();
        expect(records.fail(refresh, 'PRODUCT_LIST.LOAD_ERROR')).toBe(true);
        expect(records.isLoading()).toBe(false);
        expect(records.currentPage).toBe(1);
        expect(records.items()).toEqual([]);
        expect(records.error()).toBe('PRODUCT_LIST.LOAD_ERROR');
    });
});
