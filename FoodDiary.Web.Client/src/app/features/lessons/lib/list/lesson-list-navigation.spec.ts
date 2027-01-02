import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { of, Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../../testing/async-testing';
import { requiredItem } from '../../../../../testing/required-item';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { LessonService } from '../../api/lesson.service';
import type { LessonPage, LessonQuery } from '../../models/lesson.data';
import { LessonListFacade } from './lesson-list.facade';
import { type LessonListQuery, lessonListQueryKey } from './lesson-list-query';
import { LESSON_LIST_QUERY_STATE } from './lesson-list-query-state';

const initial: LessonListQuery = { page: 2, search: 'iron', category: 'Micronutrients', difficulty: 'Intermediate', sort: 'shortest' };
const current = signal(initial);
const locale = signal('ru');
const changes = new Subject<LessonListQuery>();
const getAll = vi.fn();
const TOTAL_PAGES = 3;
const commitAsync = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
const normalizePageAsync = vi.fn<() => Promise<boolean>>().mockResolvedValue(false);
const writeAsync = vi.fn(async (query: LessonListQuery, _options?: { replaceUrl?: boolean }): Promise<boolean> => {
    if (lessonListQueryKey(query) === lessonListQueryKey(current())) {
        return false;
    }
    current.set(query);
    changes.next(query);
    const committed = await commitAsync();
    return committed;
});

async function settleAsync(): Promise<void> {
    TestBed.tick();
    await waitForAsyncTasksAsync();
    TestBed.tick();
    await waitForAsyncTasksAsync();
}
function response(page = 2, totalPages = TOTAL_PAGES): LessonPage {
    return {
        items: [],
        page,
        pageSize: 10,
        totalCount: 40,
        totalPages,
        totalLessonCount: 40,
        readLessonCount: 0,
        availableCategories: ['Micronutrients'],
    };
}

beforeEach(() => {
    TestBed.resetTestingModule();
    current.set({ ...initial });
    locale.set('ru');
    writeAsync.mockClear();
    commitAsync.mockReset().mockResolvedValue(true);
    normalizePageAsync.mockReset().mockResolvedValue(false);
    getAll.mockReset().mockImplementation((query: LessonQuery) => of(response(query.page)));
    TestBed.configureTestingModule({
        providers: [
            LessonListFacade,
            { provide: LessonService, useValue: { getAll } },
            { provide: TranslateService, useValue: { getCurrentLang: (): string => locale(), getFallbackLang: (): string => 'en' } },
            {
                provide: LESSON_LIST_QUERY_STATE,
                useValue: {
                    initial,
                    current,
                    changes,
                    isCurrent: (query: LessonListQuery): boolean => lessonListQueryKey(query) === lessonListQueryKey(current()),
                    writeAsync,
                    normalizePageAsync,
                },
            },
        ],
    });
});

function cachedPage(): LessonPage {
    return {
        ...response(),
        items: [
            {
                id: entityId<'lesson'>('iron-ru'),
                title: 'Железо',
                category: 'Micronutrients',
                difficulty: 'Intermediate',
                estimatedReadMinutes: 9,
                isRead: false,
            },
        ],
    };
}

it('keeps the catalogue usable when restoring or updating the browser URL fails', async () => {
    normalizePageAsync.mockRejectedValueOnce(new Error('Cannot replace the browser history entry'));
    getAll.mockReturnValueOnce(of(cachedPage()));
    const facade = TestBed.inject(LessonListFacade);
    await settleAsync();
    expect(normalizePageAsync).toHaveBeenCalledOnce();
    expect(facade.lessons()).toEqual(cachedPage().items);

    commitAsync.mockRejectedValueOnce(new Error('Cannot write the new browser history entry'));
    getAll.mockReturnValueOnce(of(cachedPage()));
    facade.updateFilters({ sort: 'recommended' });
    await settleAsync();
    expect(getAll).toHaveBeenLastCalledWith(expect.objectContaining({ search: initial.search, sort: 'recommended' }));
    expect(facade.lessons()).toEqual(cachedPage().items);

    facade.updateFilters({ sort: initial.sort });
    await settleAsync();
    expect(getAll).toHaveBeenLastCalledWith(expect.objectContaining({ search: initial.search, sort: initial.sort }));
    expect(facade.hasLoadError()).toBe(false);
});

describe('LessonListFacade unread filter', () => {
    it('keeps the recommendation and categories but hides stale rows until the unread filter resolves', async () => {
        const page = cachedPage();
        const all = {
            ...page,
            nextLesson: { ...requiredItem(page.items, 0), id: entityId<'lesson'>('next') },
            items: page.items.map(item => ({ ...item, isRead: true })),
        };
        getAll.mockReturnValueOnce(of(all));
        const facade = TestBed.inject(LessonListFacade);
        await settleAsync();

        const unread = { ...all, page: 1, items: [], totalCount: 0, totalPages: 0 };
        for (const unreadOnly of [true, false]) {
            const pending = new Subject<LessonPage>();
            getAll.mockReturnValueOnce(pending);
            facade.updateFilters({ unreadOnly });
            await settleAsync();
            expect(facade.isLoading()).toBe(true);
            expect(facade.page().nextLesson).toEqual(all.nextLesson);
            expect(facade.catalogue().availableCategories).toEqual(all.availableCategories);
            expect(facade.hasCurrentPage()).toBe(false);
            expect(facade.lessons()).toEqual([]);
            expect(current().page).toBe(1);

            const result = unreadOnly ? unread : { ...all, page: 1 };
            pending.next(result);
            pending.complete();
            await settleAsync();
            expect(facade.hasCurrentPage()).toBe(true);
            expect(facade.page()).toEqual(result);
        }
    });

    it('clears stale rows on an unread filter error while retaining the recommendation for retry', async () => {
        const page = cachedPage();
        const nextLesson = { ...requiredItem(page.items, 0), id: entityId<'lesson'>('next') };
        getAll.mockReturnValueOnce(of({ ...page, nextLesson }));
        const facade = TestBed.inject(LessonListFacade);
        await settleAsync();
        const pending = new Subject<LessonPage>();
        getAll.mockReturnValueOnce(pending);
        facade.updateFilters({ unreadOnly: true });
        await settleAsync();
        pending.error(new Error('Unavailable'));
        await settleAsync();
        expect(facade.hasLoadError()).toBe(true);
        expect(facade.page().nextLesson).toEqual(nextLesson);
        expect(facade.lessons()).toEqual([]);
    });
});

describe('LessonListFacade result identity', () => {
    it('discards an old-language response even before the replacement request starts', async () => {
        const pending = new Subject<LessonPage>();
        getAll.mockReturnValueOnce(pending);
        const facade = TestBed.inject(LessonListFacade);
        await settleAsync();

        locale.set('en');
        pending.next(cachedPage());
        pending.complete();
        await settleAsync();

        expect(facade.lessons()).toEqual([]);
        expect(getAll).toHaveBeenLastCalledWith(expect.objectContaining({ locale: 'en' }));
        expect(facade.hasLoadError()).toBe(false);
    });

    it('never reuses a previous category while the new category loads or fails', async () => {
        getAll.mockReturnValueOnce(of(cachedPage()));
        const facade = TestBed.inject(LessonListFacade);
        await settleAsync();
        expect(facade.lessons()).toHaveLength(1);
        await settleAsync();
        const pending = new Subject<LessonPage>();
        getAll.mockReturnValueOnce(pending);
        const next = { ...initial, category: 'Macronutrients' };
        current.set(next);
        changes.next(next);
        await settleAsync();
        expect(facade.lessons()).toEqual([]);
        pending.error(new Error('Unavailable'));
        await settleAsync();
        expect(facade.hasLoadError()).toBe(true);
        expect(facade.lessons()).toEqual([]);
    });

    it('keeps cached results only for retries with the same locale and query', async () => {
        getAll.mockReturnValueOnce(of(cachedPage()));
        const facade = TestBed.inject(LessonListFacade);
        await settleAsync();
        const retry = new Subject<LessonPage>();
        getAll.mockReturnValueOnce(retry);
        facade.retryLessons();
        await settleAsync();
        expect(facade.lessons()).toHaveLength(1);
        const translated = new Subject<LessonPage>();
        getAll.mockReturnValueOnce(translated);
        locale.set('en');
        await settleAsync();
        expect(facade.lessons()).toEqual([]);
        translated.error(new Error('Unavailable'));
        await settleAsync();
        expect(facade.hasLoadError()).toBe(true);
        expect(facade.lessons()).toEqual([]);
    });
});
describe('LessonListFacade route list state', () => {
    it('restores all URL fields before fetching the catalogue', async () => {
        const facade = TestBed.inject(LessonListFacade);
        await settleAsync();
        expect(getAll).toHaveBeenLastCalledWith({ ...initial, locale: 'ru', pageSize: 10, separateNext: false });
        expect(facade.pageIndex()).toBe(1);
        expect(facade.categoryFilter()).toBe('Micronutrients');
    });
    it('restores browser query changes and keeps a genuine empty first page without retry loops', async () => {
        const facade = TestBed.inject(LessonListFacade);
        await settleAsync();
        getAll.mockImplementation((query: LessonQuery) => of({ ...response(query.page, 0), totalCount: 0 }));
        const query = { ...initial, page: 1, search: 'missing' };
        current.set(query);
        changes.next(query);
        await settleAsync();
        expect(facade.searchQuery()).toBe('missing');
        expect(facade.pageIndex()).toBe(0);
        const calls = getAll.mock.calls.length;
        await settleAsync();
        expect(getAll).toHaveBeenCalledTimes(calls);
    });
    it('recovers only the current out-of-range page with replacement history', async () => {
        getAll.mockImplementation((query: LessonQuery) => of(response(query.page, 1)));
        TestBed.inject(LessonListFacade);
        await settleAsync();
        await settleAsync();
        expect(writeAsync).toHaveBeenCalledWith({ ...initial, page: 1 }, { replaceUrl: true });
        expect(getAll).toHaveBeenLastCalledWith({ ...initial, page: 1, locale: 'ru', pageSize: 10, separateNext: false });
    });
    it('ignores an obsolete empty response after a newer browser query', async () => {
        const old = new Subject<LessonPage>();
        getAll.mockReturnValueOnce(old);
        const facade = TestBed.inject(LessonListFacade);
        await settleAsync();
        const next = { ...initial, page: 1, category: 'Macronutrients' };
        current.set(next);
        changes.next(next);
        await settleAsync();
        writeAsync.mockClear();
        old.next(response(2, 0));
        old.complete();
        await settleAsync();
        expect(current()).toEqual(next);
        expect(writeAsync).not.toHaveBeenCalledWith(expect.anything(), { replaceUrl: true });
        expect(facade.categoryFilter()).toBe('Macronutrients');
    });
    it('keeps a pending search edit when the old page becomes empty before debounce', async () => {
        const old = new Subject<LessonPage>();
        getAll.mockReturnValueOnce(old);
        const facade = TestBed.inject(LessonListFacade);
        await settleAsync();
        facade.updateFilters({ search: 'new draft' });
        TestBed.tick();
        writeAsync.mockClear();
        old.next(response(2, 0));
        old.complete();
        await settleAsync();
        expect(facade.searchQuery()).toBe('new draft');
        expect(writeAsync).not.toHaveBeenCalled();
        await vi.waitFor(() => {
            TestBed.tick();
            expect(current()).toEqual({ ...initial, page: 1, search: 'new draft' });
        });
        await settleAsync();
        expect(getAll).toHaveBeenLastCalledWith({
            ...initial,
            page: 1,
            search: 'new draft',
            locale: 'ru',
            pageSize: 10,
            separateNext: false,
        });
    });
});
