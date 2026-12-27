import { type Signal, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { convertToParamMap, type NavigationExtras, Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../../testing/async-testing';
import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { LessonListFacade } from '../../lib/list/lesson-list.facade';
import { type LessonListQuery, readLessonListQuery } from '../../lib/list/lesson-list-query';
import { LessonListRouteStateFacade } from '../../lib/list/lesson-list-route-state.facade';
import type { LessonSummary } from '../../models/lesson.data';
import { LessonsListPageComponent } from './lessons-list-page';

it('keeps the list visible when appending, but shows loading on an empty later page', () => {
    const facade = createFacadeStub([createSummary()]);
    const component = createComponent(facade);
    facade.isLoading.set(true);
    facade.pageIndex.set(1);
    expect(component['loading']()).toBe(false);
    facade.lessons.set([]);
    expect(component['loading']()).toBe(true);
});

it('keeps a mobile search visible for a committed term and resets the expanded filters together', () => {
    const facade = createFacadeStub();
    const component = createComponent(facade);
    expect(component['showMobileSearch']()).toBe(false);
    facade.searchQuery.set('salt');
    expect(component['showMobileSearch']()).toBe(true);
    component['searchExpanded'].set(true);
    component['filtersExpanded'].set(true);
    component['resetFilters']();
    expect(component['searchExpanded']()).toBe(false);
    expect(component['filtersExpanded']()).toBe(false);
    expect(facade.updateFilters).toHaveBeenCalledExactlyOnceWith({
        category: null,
        difficulty: null,
        search: '',
        sort: 'recommended',
        unreadOnly: false,
    });
});

describe('LessonsListPageComponent', () => {
    it('uses the first value from a repeated search parameter in the bound list query', () => {
        const bind = vi.fn<(query: Signal<LessonListQuery>) => void>();
        TestBed.configureTestingModule({ providers: [provideTranslateTesting(), { provide: Router, useValue: createRouterStub() }] });
        TestBed.overrideComponent(LessonsListPageComponent, {
            set: {
                providers: [
                    { provide: LessonListFacade, useValue: createFacadeStub() },
                    { provide: LessonListRouteStateFacade, useValue: { bind } },
                ],
            },
        });
        const fixture = TestBed.createComponent(LessonsListPageComponent);
        fixture.componentRef.setInput('search', ['iron', 'water']);

        expect(bind).toHaveBeenCalledOnce();
        expect(requiredItem(bind.mock.calls, 0)[0]()).toMatchObject({ search: 'iron' });
    });

    it('maps authoritative list progress and lesson metadata', () => {
        const facade = createFacadeStub([createSummary({ isRead: true })]);
        const component = createComponent(facade);

        expect(component['progress']()).toEqual({ read: 1, total: 1, percent: 100 });
        expect(component['lessons']()[0]).toMatchObject({
            categoryLabelKey: 'LESSONS.CATEGORY.Macronutrients',
            difficultyLabelKey: 'LESSONS.DIFFICULTY.Beginner',
            difficultyLevel: 1,
        });
    });

    it('updates server category filter and resets pagination', () => {
        const facade = createFacadeStub([createSummary({ category: 'Hydration' }), createSummary({ id: entityId<'lesson'>('lesson-2') })]);
        const component = createComponent(facade);

        component['filterByCategory']('Hydration');

        expect(facade.updateFilters).toHaveBeenCalledExactlyOnceWith({ category: 'Hydration' });
    });

    it('updates server search query', () => {
        const facade = createFacadeStub([
            createSummary({ title: 'Protein', summary: 'Muscle recovery' }),
            createSummary({ id: entityId<'lesson'>('lesson-2'), title: 'Hydration', summary: 'Water balance' }),
        ]);
        const component = createComponent(facade);

        component['updateSearch']('water');

        expect(facade.updateFilters).toHaveBeenCalledExactlyOnceWith({ search: 'water' });
    });

    it('carries the committed filters and page into the selected lesson URL', () => {
        const facade = createFacadeStub();
        const router = createRouterStub();
        const filters = { search: 'Water', page: '2', category: 'Hydration', difficulty: 'Beginner', sort: 'shortest', unread: '1' };
        const component = createComponent(facade, router, readLessonListQuery(convertToParamMap(filters)));

        component['openLesson'](entityId<'lesson'>('lesson-1'));

        expect(router.navigate).toHaveBeenCalledWith(['/lessons', 'lesson-1'], { queryParams: filters });
    });
});

type FacadeStub = {
    categoryFilter: ReturnType<typeof signal<string | null>>;
    difficultyFilter: ReturnType<typeof signal<string | null>>;
    searchQuery: ReturnType<typeof signal<string>>;
    sortOrder: ReturnType<typeof signal<'recommended' | 'shortest'>>;
    pageIndex: ReturnType<typeof signal<number>>;
    page: ReturnType<
        typeof signal<{
            items: LessonSummary[];
            page: number;
            pageSize: number;
            totalCount: number;
            totalPages: number;
            totalLessonCount: number;
            readLessonCount: number;
            availableCategories: string[];
        }>
    >;
    lessons: ReturnType<typeof signal<LessonSummary[]>>;
    isLoading: ReturnType<typeof signal<boolean>>;
    updateFilters: ReturnType<typeof vi.fn<LessonListFacade['updateFilters']>>;
};

function createComponent(
    facade: FacadeStub,
    router = createRouterStub(),
    query = readLessonListQuery(convertToParamMap({})),
): LessonsListPageComponent {
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: LessonListFacade, useValue: { ...facade, catalogue: facade.page } },
            { provide: ViewportService, useValue: { isMobile: signal(true) } },
            { provide: LessonListRouteStateFacade, useValue: { bind: vi.fn(), current: signal(query) } },
            { provide: Router, useValue: router },
        ],
    });

    return TestBed.runInInjectionContext(() => new LessonsListPageComponent());
}

function createRouterStub(): { navigate: ReturnType<typeof vi.fn<(commands: string[], extras?: NavigationExtras) => Promise<boolean>>> } {
    return {
        navigate: vi.fn(async () => {
            await waitForAsyncTasksAsync();
            return true;
        }),
    };
}

function createFacadeStub(lessons: LessonSummary[] = []): FacadeStub {
    return {
        categoryFilter: signal<string | null>(null),
        difficultyFilter: signal<string | null>(null),
        searchQuery: signal(''),
        sortOrder: signal<'recommended' | 'shortest'>('recommended'),
        pageIndex: signal(0),
        page: signal({
            items: lessons,
            page: 1,
            pageSize: 10,
            totalCount: lessons.length,
            totalPages: lessons.length > 0 ? 1 : 0,
            totalLessonCount: lessons.length,
            readLessonCount: lessons.filter(lesson => lesson.isRead).length,
            availableCategories: [...new Set(lessons.map(lesson => lesson.category))],
        }),
        lessons: signal(lessons),
        isLoading: signal(false),
        updateFilters: vi.fn<LessonListFacade['updateFilters']>(),
    };
}

function createSummary(overrides: Partial<LessonSummary> = {}): LessonSummary {
    return {
        id: entityId<'lesson'>('lesson-1'),
        title: 'Macros',
        summary: 'Macro basics',
        category: 'Macronutrients',
        difficulty: 'Beginner',
        estimatedReadMinutes: 5,
        isRead: false,
        ...overrides,
    };
}
