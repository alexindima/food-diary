import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { beforeEach, expect, it, vi } from 'vitest';

import type { PageOf } from '../app/shared/models/page-of.data';
import type { FavoritesPageState } from '../app/shared/ui/favorites/favorites-page-state';

const PAGE_SIZE = 10;
const TOTAL_ITEMS = 23;
const STALE_TOTAL = 99;

type Picker<T extends { id: string }> = Pick<
    FavoritesPageState<T>,
    'loading' | 'failed' | 'total' | 'page' | 'removedIds' | 'load' | 'markRemoved' | 'markRestored'
>;

type PageQuery<T> = (page: number, limit: number, search: string) => Observable<PageOf<T>>;

function page<T>(totalItems = TOTAL_ITEMS): PageOf<T> {
    return { data: [], page: 1, limit: PAGE_SIZE, totalItems, totalPages: Math.ceil(totalItems / PAGE_SIZE) };
}

export function registerFavoritesPickerTests<T extends { id: string }>(
    facadeType: Type<Picker<T>>,
    serviceType: Type<{ getPage: PageQuery<T> }>,
    unknownId: T['id'],
): void {
    let facade: Picker<T>;
    const api = { getPage: vi.fn<PageQuery<T>>() };

    beforeEach(() => {
        api.getPage.mockReset().mockReturnValue(of(page<T>()));
        TestBed.configureTestingModule({ providers: [facadeType, { provide: serviceType, useValue: api }] });
        facade = TestBed.inject(facadeType);
    });
    it('waits for a request and passes the page, page size and trimmed search', () => {
        TestBed.tick();
        expect(api.getPage).not.toHaveBeenCalled();
        facade.load(2, ' rice ');
        TestBed.tick();
        expect(api.getPage).toHaveBeenCalledExactlyOnceWith(2, PAGE_SIZE, 'rice');
        expect(facade.total()).toBe(TOTAL_ITEMS);
        expect(facade.page()).toBe(2);
        expect(facade.loading()).toBe(false);
    });

    it('cancels obsolete requests so late results cannot overwrite a new search', () => {
        const old = new Subject<PageOf<T>>();
        const latest = new Subject<PageOf<T>>();
        api.getPage.mockReturnValueOnce(old).mockReturnValueOnce(latest);
        facade.load();
        TestBed.tick();
        expect(old.observed).toBe(true);
        facade.load(1, 'rice');
        TestBed.tick();
        expect(old.observed).toBe(false);
        expect(facade.loading()).toBe(true);
        old.next(page<T>(STALE_TOTAL));
        expect(facade.total()).toBe(0);
        latest.next(page<T>(2));
        latest.complete();
        expect(facade.total()).toBe(2);
        expect(facade.failed()).toBe(false);
    });

    it('keeps an error distinct from an empty result and retries the same page', () => {
        api.getPage.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.load(2, 'rice');
        TestBed.tick();
        expect(facade.failed()).toBe(true);
        expect(facade.loading()).toBe(false);
        facade.load(facade.page());
        TestBed.tick();
        expect(api.getPage).toHaveBeenCalledTimes(2);
        expect(facade.total()).toBe(TOTAL_ITEMS);
        expect(api.getPage).toHaveBeenLastCalledWith(2, PAGE_SIZE, 'rice');
        expect(facade.failed()).toBe(false);
    });

    it('unsubscribes an in-flight request when the dialog scope is destroyed', () => {
        const request = new Subject<PageOf<T>>();
        api.getPage.mockReturnValue(request);
        facade.load();
        TestBed.tick();
        expect(request.observed).toBe(true);
        TestBed.resetTestingModule();
        expect(request.observed).toBe(false);
    });

    it('ignores mutations for unknown rows', () => {
        facade.load();
        TestBed.tick();
        facade.markRemoved(unknownId);
        facade.markRestored(unknownId);
        expect(facade.total()).toBe(TOTAL_ITEMS);
        expect(facade.removedIds().size).toBe(0);
        expect(api.getPage).toHaveBeenCalledTimes(1);
    });
}
