import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { UserService } from '../../../../shared/api/user.service';
import type { ClientTask, DietologistRecommendation } from '../../../../shared/models/dietologist.data';
import { calendarDate, utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { DIETOLOGIST_RELATIONSHIP_ACTIONS } from '../../../dietologist/contracts/relationship-actions';
import type { ClientTaskPlan } from '../../api/client-tasks.service';
import { DIARY_TASKS } from '../../contracts/diary-tasks';
import { RecommendationDraftsFacade } from '../../lib/recommendation-drafts.facade';
import { RecommendationsFacade } from '../../lib/recommendations.facade';
import { RecommendationsPlanFacade } from '../../lib/recommendations-plan.facade';
import { RecommendationsPageComponent } from './recommendations-page';

const advice: DietologistRecommendation = {
    id: entityId<'recommendation'>('a'),
    dietologistUserId: entityId<'user'>('doctor'),
    dietologistFirstName: 'Anna',
    dietologistLastName: null,
    createdAtUtc: utcInstant('2026-12-30T09:00:00Z'),
    readAtUtc: null,
    text: 'Lunch. Review your meal.',
    isRead: true,
    canComment: true,
};
const completed: ClientTask = {
    id: entityId<'client-task'>('lunch'),
    clientUserId: entityId<'user'>('client'),
    dietologistUserId: advice.dietologistUserId,
    dietologistFirstName: 'Anna',
    recommendationId: advice.id,
    title: 'Log lunch',
    details: null,
    createdAtUtc: advice.createdAtUtc,
    dueAtUtc: utcInstant('2026-12-30T19:00:00Z'),
    status: 'Completed',
    statusChangedAtUtc: utcInstant('2026-12-30T13:00:00Z'),
    canChangeStatus: true,
    isOverdue: false,
    mealType: 'Lunch',
    mealDate: '2026-12-30',
    linkedMealId: entityId<'meal'>('salad'),
    linkedMealDate: calendarDate('2026-12-30'),
};
const reopened: ClientTask = {
    ...completed,
    status: 'Open',
    statusChangedAtUtc: utcInstant('2026-12-30T13:00:05Z'),
    linkedMealId: null,
    linkedMealDate: null,
    dietologistFirstName: null,
};
const initialPlan: ClientTaskPlan = { nearest: null, hasTasks: true, undated: [], scheduled: [completed] };

class PlanReads {
    public current = completed;
    public readonly advicePage = vi.fn(() => of([advice]));
    public readonly taskPlan = vi.fn<RecommendationsFacade['taskPlan']>(() => of(initialPlan));
    public readonly taskPage = vi.fn<RecommendationsFacade['taskPage']>((_page, filter) =>
        of(filter.undatedOnly === true || (filter.openOnly === true && this.current.status !== 'Open') ? [] : [this.current]),
    );
    public readonly getMyTasks = vi.fn<RecommendationsFacade['getMyTasks']>((_filter, firstPage) => of(firstPage ?? [this.current]));
    public readonly getCommentPage = vi.fn(() => of({ data: [], page: 1, totalPages: 1, totalItems: 0, limit: 20 }));
    public readonly changeTaskStatus = vi.fn(() => of(reopened));
}

function setup(): {
    api: PlanReads;
    changed: Subject<ClientTask>;
    fixture: ComponentFixture<RecommendationsPageComponent>;
    plan: RecommendationsPlanFacade;
    root: HTMLElement;
} {
    const api = new PlanReads();
    const changed = new Subject<ClientTask>();
    TestBed.configureTestingModule({
        imports: [RecommendationsPageComponent],
        providers: [
            provideRouter([]),
            provideTranslateTesting(),
            RecommendationDraftsFacade,
            { provide: UserService, useValue: { user: vi.fn(() => null) } },
            { provide: AuthService, useValue: { getUserId: vi.fn(() => completed.clientUserId) } },
            { provide: RecommendationsFacade, useValue: api },
            { provide: DIARY_TASKS, useValue: { changed$: changed.asObservable() } },
            { provide: DIETOLOGIST_RELATIONSHIP_ACTIONS, useValue: { getRelationship: vi.fn(() => of({ status: 'Accepted' })) } },
        ],
    });
    const fixture = TestBed.createComponent(RecommendationsPageComponent);
    const root: unknown = fixture.nativeElement;
    if (!(root instanceof HTMLElement)) {
        throw new Error('Missing recommendations page');
    }
    return { api, changed, fixture, plan: fixture.debugElement.injector.get(RecommendationsPlanFacade), root };
}

describe('Diary undo while reading recommendations', () => {
    it('patches the existing discussion and its linked tasks without losing the draft, scroll or loaded pages', async () => {
        const { api, changed, fixture, root, plan } = setup();
        const router = TestBed.inject(Router);
        await router.navigate([], { queryParams: { recommendationId: advice.id } });
        fixture.detectChanges();
        await fixture.whenStable();
        const timeline = root.querySelector<HTMLElement>('.timeline');
        const composer = root.querySelector('textarea');
        if (composer === null || timeline === null) {
            throw new Error('Missing open discussion');
        }
        composer.value = 'My unsent note';
        composer.dispatchEvent(new Event('input', { bubbles: true }));
        await fixture.whenStable();
        const scrollOffset = 125;
        timeline.scrollTop = scrollOffset;
        api.current = reopened;
        changed.next(reopened);
        await fixture.whenStable();
        expect(root.querySelector('.timeline')).toBe(timeline);
        expect(timeline.scrollTop).toBe(scrollOffset);
        expect(root.querySelector('textarea')?.value).toBe('My unsent note');
        expect(plan.linked.rows()[0]).toMatchObject({ status: 'Open', linkedMealId: null, dietologistFirstName: 'Anna' });
        expect(api.getCommentPage).toHaveBeenCalledTimes(1);
        expect(api.taskPage.mock.calls.filter(([, filter]) => filter.recommendationId === advice.id)).toHaveLength(1);
        const button = root.querySelector<HTMLButtonElement>('fd-task-rows .diary fd-ui-button button');
        expect(button?.textContent).toContain('CLIENT_TASKS.OPEN_DIARY');
        const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
        button?.click();
        expect(navigate).toHaveBeenCalledWith(['/meals'], {
            queryParams: { taskId: completed.id, dateFrom: completed.mealDate, dateTo: completed.mealDate },
        });
        expect(api.changeTaskStatus).not.toHaveBeenCalled();
    });

    it('updates the weekly list and the nearest task in place after undo', async () => {
        const { api, changed, fixture, root, plan } = setup();
        await TestBed.inject(Router).navigate([], { queryParams: { week: completed.mealDate } });
        fixture.detectChanges();
        await fixture.whenStable();
        expect(api.getMyTasks).toHaveBeenCalledWith(expect.anything(), [completed]);
        const week = plan.week();
        api.current = reopened;
        changed.next(reopened);
        await fixture.whenStable();
        expect(plan.week()).toBe(week);
        expect(plan.day()).toBeNull();
        expect(plan.dates()[0]?.status).toBe('Open');
        expect(plan.nearest.value()?.id).toBe(completed.id);
        expect(root.querySelector('fd-task-week .diary fd-ui-button')?.textContent).toContain('CLIENT_TASKS.OPEN_DIARY');
        expect(api.taskPlan).toHaveBeenCalledOnce();
        expect(api.getMyTasks).toHaveBeenCalledOnce();
        expect(api.taskPage.mock.calls.filter(([, filter]) => filter.openOnly === true)).toHaveLength(1);
    });

    it('keeps detail and plan on the returned version when undo arrives during the initial read', async () => {
        const { api, changed, fixture, plan } = setup();
        const old = new Subject<ClientTaskPlan>();
        api.taskPlan.mockReturnValueOnce(old);
        await TestBed.inject(Router).navigate([], { queryParams: { taskId: completed.id } });
        fixture.detectChanges();
        await vi.waitFor(() => {
            expect(old.observed).toBe(true);
            expect(plan.detail.value()?.status).toBe('Completed');
        });
        api.current = reopened;
        changed.next(reopened);
        old.next(initialPlan);
        old.complete();
        await fixture.whenStable();
        expect(plan.dates()[0]?.status).toBe('Open');
        expect(plan.nearest.value()?.id).toBe(reopened.id);
        expect(plan.detail.value()).toMatchObject({ status: 'Open', linkedMealId: null, linkedMealDate: null });
    });
});

describe('Diary notifications and task list ownership', () => {
    it('does not apply live updates to an archived relationship', async () => {
        const { changed, fixture, plan } = setup();
        await TestBed.inject(Router).navigate([], { queryParams: { archive: '1' } });
        fixture.detectChanges();
        await fixture.whenStable();
        expect(plan.archived()).toBe(true);
        changed.next(reopened);
        expect(plan.tasks.rows().find(row => row.id === completed.id)?.status).toBe('Completed');
    });
    it('patches the linked task without affecting its siblings', async () => {
        const { changed, fixture, plan, api } = setup();
        const sibling = { ...completed, id: entityId<'client-task'>('sibling') };
        api.taskPlan.mockReturnValue(of({ ...initialPlan, scheduled: [completed, sibling] }));
        fixture.detectChanges();
        await fixture.whenStable();
        changed.next(reopened);
        expect(plan.dates().map(row => row.status)).toEqual(['Open', 'Completed']);
    });
});
