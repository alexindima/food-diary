import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
    ActivatedRoute,
    convertToParamMap,
    type NavigationExtras,
    provideRouter,
    Router,
    withComponentInputBinding,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../../testing/async-testing';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { LessonFacade } from '../../lib/lesson.facade';
import type { LessonDetail } from '../../models/lesson.data';
import { LessonDetailPageComponent } from './lesson-detail-page';

describe('LessonDetailPageComponent', () => {
    it('loads the current lesson when Angular reuses the detail route', async () => {
        const facade = createFacadeStub(null);
        facade.loadLesson.mockImplementation(id => {
            facade.selectedLesson.set(id === null ? null : createDetail({ id, title: id }));
        });
        TestBed.configureTestingModule({
            imports: [LessonDetailPageComponent],
            providers: [
                provideTranslateTesting(),
                provideRouter([{ path: 'lessons/:id', component: LessonDetailPageComponent }], withComponentInputBinding()),
            ],
        });
        TestBed.overrideComponent(LessonDetailPageComponent, {
            set: { providers: [{ provide: LessonFacade, useValue: facade }] },
        });
        const harness = await RouterTestingHarness.create();
        const first = await harness.navigateByUrl('/lessons/lesson-1', LessonDetailPageComponent);
        const second = await harness.navigateByUrl('/lessons/lesson-2', LessonDetailPageComponent);

        expect(second).toBe(first);
        expect(facade.loadLesson.mock.calls.map(([id]) => id)).toEqual(['lesson-1', 'lesson-2']);
        second['markRead']();
        expect(facade.markRead).toHaveBeenCalledWith('lesson-2');
        await harness.navigateByUrl('/lessons/lesson-2?from=notice', LessonDetailPageComponent);
        expect(facade.loadLesson).toHaveBeenCalledTimes(2);
    });
    it('loads lesson from route param and maps detail view', () => {
        const facade = createFacadeStub(createDetail());
        const component = createComponent(facade, 'lesson-1');

        expect(facade.loadLesson).toHaveBeenCalledWith('lesson-1', expect.objectContaining({ page: 1 }));
        expect(component['lesson']()).toMatchObject({
            categoryLabelKey: 'LESSONS.CATEGORY.Macronutrients',
            difficultyLabelKey: 'LESSONS.DIFFICULTY.Beginner',
        });
    });

    it('clears the selected lesson when the route id is missing', () => {
        const facade = createFacadeStub(null);

        createComponent(facade, null);

        expect(facade.loadLesson).toHaveBeenCalledExactlyOnceWith(null, expect.objectContaining({ page: 1 }));
    });

    it('marks unread lesson as read', () => {
        const facade = createFacadeStub(createDetail({ isRead: false }));
        const component = createComponent(facade, 'lesson-1');

        component['markRead']();

        expect(facade.markRead).toHaveBeenCalledWith('lesson-1');
    });

    it('does not mark already read lesson', () => {
        const facade = createFacadeStub(createDetail({ isRead: true }));
        const component = createComponent(facade, 'lesson-1');

        component['markRead']();

        expect(facade.markRead).not.toHaveBeenCalled();
    });

    it('navigates back to the filtered list without forwarding unrelated parameters', () => {
        const facade = createFacadeStub(createDetail());
        const router = createRouterStub();
        const filters = { search: 'Water', page: '2', category: 'Hydration', difficulty: 'Beginner', sort: 'shortest', unread: '1' };
        const component = createComponent(facade, 'lesson-1', router, { ...filters, from: 'notice' });

        component['goBack']();

        expect(router.navigate).toHaveBeenCalledWith(['/lessons'], { queryParams: filters });
    });
});

type FacadeStub = Pick<LessonFacade, 'hasDetailError' | 'isLessonMissing' | 'isMarkingRead' | 'markReadFailed'> & {
    selectedLesson: ReturnType<typeof signal<LessonDetail | null>>;
    isDetailLoading: ReturnType<typeof signal<boolean>>;
    loadLesson: ReturnType<typeof vi.fn<LessonFacade['loadLesson']>>;
    followingLesson: typeof LessonFacade.prototype.followingLesson;
    markRead: ReturnType<typeof vi.fn<(id: string) => void>>;
};

function createComponent(
    facade: FacadeStub,
    routeId: string | null,
    router = createRouterStub(),
    queryParams: Record<string, string> = {},
): LessonDetailPageComponent {
    TestBed.configureTestingModule({
        imports: [LessonDetailPageComponent],
        providers: [
            provideTranslateTesting(),
            { provide: Router, useValue: router },
            { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(queryParams) } } },
        ],
    });
    TestBed.overrideComponent(LessonDetailPageComponent, {
        set: { providers: [{ provide: LessonFacade, useValue: facade }] },
    });
    const fixture = TestBed.createComponent(LessonDetailPageComponent);
    fixture.componentRef.setInput('id', routeId ?? undefined);
    fixture.detectChanges();
    return fixture.componentInstance;
}

function createRouterStub(): { navigate: ReturnType<typeof vi.fn<(commands: string[], extras?: NavigationExtras) => Promise<boolean>>> } {
    return {
        navigate: vi.fn(async () => {
            await waitForAsyncTasksAsync();
            return true;
        }),
    };
}

function createFacadeStub(lesson: LessonDetail | null): FacadeStub {
    return {
        selectedLesson: signal(lesson),
        isDetailLoading: signal(false),
        hasDetailError: signal(false),
        isLessonMissing: signal(false),
        isMarkingRead: signal(false),
        markReadFailed: signal(false),
        followingLesson: signal(null),
        loadLesson: vi.fn(),
        markRead: vi.fn(),
    };
}

function createDetail(overrides: Partial<LessonDetail> = {}): LessonDetail {
    return {
        id: entityId<'lesson'>('lesson-1'),
        title: 'Macros',
        summary: 'Macro basics',
        category: 'Macronutrients',
        difficulty: 'Beginner',
        estimatedReadMinutes: 5,
        isRead: false,
        content: 'Lesson content',
        ...overrides,
    };
}
