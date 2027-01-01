import { computed, DestroyRef, effect, inject, Injectable, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { debounceTime, distinctUntilChanged, map, type Observable } from 'rxjs';

import { resolveTranslateLanguage } from '../../../../shared/i18n/translate-language.utils';
import { resolvePaginationPage } from '../../../../shared/navigation/pagination-query.utils';
import { LessonService } from '../../api/lesson.service';
import type { LessonPage } from '../../models/lesson.data';
import { type LessonListQuery, lessonListQueryKey } from './lesson-list-query';
import { LESSON_LIST_QUERY_STATE } from './lesson-list-query-state';

export const LESSON_PAGE_SIZE = 10;
const SEARCH_DEBOUNCE_MS = 300;

type LessonListFilters = Omit<LessonListQuery, 'page'>;

@Injectable()
export class LessonListFacade {
    private readonly destroyRef = inject(DestroyRef);
    private readonly service = inject(LessonService);
    private readonly translateService = inject(TranslateService);
    private readonly queryState = inject(LESSON_LIST_QUERY_STATE);
    private readonly initialQuery = this.queryState.initial;
    private readonly lastLoadedPage = signal<{ key: string; page: LessonPage } | null>(null);

    private readonly filters = signal<LessonListFilters>(this.initialQuery);
    public readonly categoryFilter = computed(() => this.filters().category);
    public readonly difficultyFilter = computed(() => this.filters().difficulty);
    public readonly searchQuery = computed(() => this.filters().search);
    public readonly sortOrder = computed(() => this.filters().sort);
    public readonly unreadOnly = computed(() => this.filters().unreadOnly === true);
    public readonly showRecommendation = computed(
        () => this.searchQuery().trim() === '' && this.difficultyFilter() === null && this.sortOrder() === 'recommended',
    );
    public readonly pageIndex = signal(this.initialQuery.page - 1);
    private readonly debouncedSearchQuery = toSignal(
        toObservable(this.searchQuery).pipe(debounceTime(SEARCH_DEBOUNCE_MS), distinctUntilChanged()),
        { initialValue: this.initialQuery.search },
    );
    private readonly lessonsResource = rxResource({
        params: () => ({ ...this.queryState.current(), locale: this.getCurrentLocale() }),
        stream: ({ params }) => this.loadListPage(params),
    });

    public readonly page = computed<LessonPage>(
        () =>
            this.currentLoadedPage() ??
            this.cachedListPage() ?? {
                items: [],
                page: this.pageIndex() + 1,
                pageSize: LESSON_PAGE_SIZE,
                totalCount: 0,
                totalPages: 0,
                totalLessonCount: 0,
                readLessonCount: 0,
                availableCategories: [],
            },
    );
    public readonly lessons = computed(() => this.page().items);
    public readonly catalogue = computed(() => {
        const last = this.lastLoadedPage();
        const sameLocale = last?.key.startsWith(`${this.getCurrentLocale()}:`) === true;
        return this.currentLoadedPage() ?? (sameLocale ? last.page : this.page());
    });
    public readonly hasPreviousPages = computed(() => {
        const { items, page, pageSize } = this.page();
        return page > 1 && items.length <= (page - 1) * pageSize;
    });
    public readonly remaining = computed(() => {
        const { totalCount, pageSize, items } = this.page();
        return Math.min(pageSize, totalCount - items.length);
    });
    public readonly isLoading = this.lessonsResource.isLoading;
    public readonly hasCurrentPage = computed(
        () =>
            this.currentLoadedPage() !== null ||
            this.lastLoadedPage()?.key === this.listRequestKey(this.queryState.current(), this.getCurrentLocale()),
    );
    public readonly initialLoading = computed(
        () =>
            this.isLoading() &&
            this.currentLoadedPage() === null &&
            this.lastLoadedPage()?.key.startsWith(`${this.getCurrentLocale()}:`) !== true,
    );
    public readonly hasLoadError = computed(() => this.lessonsResource.error() !== undefined);

    public constructor() {
        this.connectListRoute();
        effect(() => {
            const page = this.currentLoadedPage();
            if (page !== null) {
                this.lastLoadedPage.set({ key: this.listRequestKey(this.queryState.current(), this.getCurrentLocale()), page });
            }
        });
    }

    public updateFilters(changes: Partial<LessonListFilters>): void {
        this.filters.update(filters => ({ ...filters, ...changes }));
        this.pageIndex.set(0);
    }

    public retryLessons(): void {
        this.lessonsResource.reload();
    }

    public loadMore(): void {
        if (!this.isLoading() && this.remaining() > 0) {
            this.pageIndex.set(this.page().page);
        }
    }

    private getCurrentLocale(): string {
        const locale = resolveTranslateLanguage(this.translateService);
        return locale.replace(/[_-].*$/s, '');
    }

    private connectListRoute(): void {
        this.queryState.changes.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(query => {
            this.applyListQuery(query);
        });
        effect(() => {
            if (this.searchQuery().trim() === this.debouncedSearchQuery().trim()) {
                this.writeListQuery(this.signalListQuery());
            }
        });
        void this.queryState.normalizePageAsync().catch(() => {
            /* Keep the current list usable if navigation fails. */
        });
    }

    private signalListQuery(): LessonListQuery {
        return {
            page: this.pageIndex() + 1,
            search: this.debouncedSearchQuery().trim(),
            category: this.categoryFilter(),
            unreadOnly: this.unreadOnly() || undefined,
            difficulty: this.difficultyFilter(),
            sort: this.sortOrder(),
        };
    }

    private listRequestKey(query: LessonListQuery, locale: string): string {
        return `${locale}:${lessonListQueryKey(query)}`;
    }

    private currentLoadedPage(): LessonPage | null {
        return this.lessonsResource.hasValue() ? this.lessonsResource.value() : null;
    }

    private cachedListPage(): LessonPage | null {
        const loaded = this.lastLoadedPage();
        const query = this.queryState.current();
        const locale = this.getCurrentLocale();
        if (loaded === null || loaded.key === this.listRequestKey(query, locale)) {
            return loaded?.page ?? null;
        }
        // The unread switch resets pagination but keeps the same recommendation and categories.
        const beforeToggle = { ...query, page: loaded.page.page, unreadOnly: query.unreadOnly !== true };
        if (query.page === 1 && loaded.key === this.listRequestKey(beforeToggle, locale)) {
            return { ...loaded.page, items: [] };
        }
        return this.previousPage(query, locale);
    }

    private previousPage(query: LessonListQuery, locale: string): LessonPage | null {
        const loaded = this.lastLoadedPage();
        if (loaded?.key !== this.listRequestKey({ ...query, page: query.page - 1 }, locale)) {
            return null;
        }
        return loaded.page.items.length === loaded.page.page * loaded.page.pageSize ? loaded.page : null;
    }

    private appendPage(query: LessonListQuery & { locale: string }, page: LessonPage): LessonPage {
        const previous = this.previousPage(query, query.locale);
        if (previous === null || previous.nextLesson?.id !== page.nextLesson?.id || previous.totalCount !== page.totalCount) {
            return page;
        }
        const items = new Map(previous.items.map(lesson => [lesson.id, lesson]));
        for (const lesson of page.items) {
            items.set(lesson.id, lesson);
        }
        return { ...page, items: [...items.values()] };
    }

    private loadListPage(query: LessonListQuery & { locale: string }): Observable<LessonPage | null> {
        return this.service
            .getAll({
                ...query,
                category: query.category ?? undefined,
                difficulty: query.difficulty ?? undefined,
                search: query.search.length > 0 ? query.search : undefined,
                separateNext: query.search === '' && query.difficulty === null && query.sort === 'recommended',
                pageSize: LESSON_PAGE_SIZE,
            })
            .pipe(
                map(page => {
                    if (this.destroyRef.destroyed || !this.queryState.isCurrent(query) || query.locale !== this.getCurrentLocale()) {
                        return null;
                    }
                    if (this.searchQuery().trim() === this.debouncedSearchQuery().trim()) {
                        const resolved = resolvePaginationPage(query.page, page.totalPages);
                        if (resolved !== query.page) {
                            this.pageIndex.set(resolved - 1);
                            this.writeListQuery({ ...this.queryState.current(), page: resolved }, true);
                            return null;
                        }
                    }
                    return this.appendPage(query, page);
                }),
            );
    }

    private applyListQuery(query: LessonListQuery): void {
        this.filters.set(query);
        this.pageIndex.set(query.page - 1);
    }

    private writeListQuery(query: LessonListQuery, replaceUrl = false): void {
        void this.queryState.writeAsync(query, { replaceUrl }).catch(() => {
            /* Retain the successful list on navigation failure. */
        });
    }
}
