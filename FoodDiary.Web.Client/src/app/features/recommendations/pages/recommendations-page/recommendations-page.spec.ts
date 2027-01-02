import { Location } from '@angular/common';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { FdTourService } from 'fd-tour';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { UserService } from '../../../../shared/api/user.service';
import type { ClientTask, DietologistRecommendation } from '../../../../shared/models/dietologist.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { DIETOLOGIST_RELATIONSHIP_ACTIONS } from '../../../dietologist/contracts/relationship-actions';
import { PlanHeroComponent } from '../../components/plan-hero/plan-hero';
import { RecommendationDraftsFacade } from '../../lib/recommendation-drafts.facade';
import { PLAN_PAGE_SIZE } from '../../lib/recommendation-page-size';
import { RecommendationPages } from '../../lib/recommendation-pages';
import { adviceTitle, isOverdue, taskDay, WEEK_LENGTH, weekWindow } from '../../lib/recommendation-view';
import { RecommendationsFacade } from '../../lib/recommendations.facade';
import { RecommendationsPlanFacade } from '../../lib/recommendations-plan.facade';
import { RecommendationsPageComponent } from './recommendations-page';

const task: ClientTask = {
    id: entityId<'client-task'>('task-1'),
    clientUserId: entityId<'user'>('client'),
    dietologistUserId: entityId<'user'>('doctor'),
    title: 'Go for a walk',
    details: null,
    createdAtUtc: utcInstant('2026-05-01T09:00:00Z'),
    dueAtUtc: utcInstant('2026-05-01T10:00:00Z'),
    status: 'Open',
    statusChangedAtUtc: null,
    canChangeStatus: true,
    isOverdue: false,
};
const advice: DietologistRecommendation = {
    id: entityId<'recommendation'>('a'),
    dietologistUserId: task.dietologistUserId,
    dietologistFirstName: 'Olga',
    dietologistLastName: null,
    createdAtUtc: task.createdAtUtc,
    readAtUtc: null,
    text: 'Lunch. Add fruit.',
    isRead: false,
    canComment: true,
};

const emptyPlan = { nearest: null, undated: [], scheduled: [], hasTasks: false };

class PlanApiStub {
    public readonly advicePage = vi.fn(() => of([advice]));
    public readonly taskPlan = vi.fn<RecommendationsFacade['taskPlan']>(() =>
        of({ nearest: task, undated: [], scheduled: [task], hasTasks: true }),
    );
    public readonly taskPage = vi.fn<RecommendationsFacade['taskPage']>(() => of([task]));
    public readonly getMyTasks = vi.fn<RecommendationsFacade['getMyTasks']>((_, firstPage) => of(firstPage ?? [task]));
    public readonly markAsRead = vi.fn(() => of(undefined));
    public readonly changeTaskStatus = vi.fn(() => of(task));
}
function setup(
    status: string | null = 'Accepted',
    profileZone?: string,
): {
    api: PlanApiStub;
    fixture: ComponentFixture<RecommendationsPageComponent>;
    plan: RecommendationsPlanFacade;
} {
    const api = new PlanApiStub();
    TestBed.configureTestingModule({
        imports: [RecommendationsPageComponent],
        providers: [
            provideRouter([]),
            provideTranslateTesting(),
            RecommendationDraftsFacade,
            { provide: UserService, useValue: { user: vi.fn(() => (profileZone === undefined ? null : { timeZoneId: profileZone })) } },
            { provide: AuthService, useValue: { getUserId: vi.fn(() => task.clientUserId) } },
            { provide: RecommendationsFacade, useValue: api },
            {
                provide: DIETOLOGIST_RELATIONSHIP_ACTIONS,
                useValue: { getRelationship: vi.fn(() => of(status !== null ? { status } : null)) },
            },
        ],
    });
    const fixture = TestBed.createComponent(RecommendationsPageComponent);
    const plan = fixture.debugElement.injector.get(RecommendationsPlanFacade);
    return { api, fixture, plan };
}
describe('Recommendation card loading', () => {
    it('preserves an empty plan when refreshing the same inbox', async () => {
        const { api, fixture, plan } = setup();
        const first = new Subject<DietologistRecommendation[]>();
        api.advicePage.mockReturnValueOnce(first);
        api.taskPlan.mockReturnValue(of(emptyPlan));
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('[aria-busy="true"] [inert] fd-page-skeleton')).toBeInstanceOf(HTMLElement);
        expect(host.querySelector('fd-plan-hero')).toBeNull();
        first.next([]);
        first.complete();
        await fixture.whenStable();
        const hero = host.querySelector('fd-plan-hero');
        expect(hero).toBeInstanceOf(HTMLElement);
        const next = new Subject<DietologistRecommendation[]>();
        api.advicePage.mockReturnValueOnce(next);
        plan.advice.reload();
        fixture.detectChanges();
        expect(host.querySelector('[aria-busy="true"] fd-plan-hero')).toBe(hero);
        expect(host.querySelector('fd-page-skeleton')).toBeNull();
        next.next([]);
        next.complete();
        await fixture.whenStable();
        expect(host.querySelector('fd-plan-hero')).toBe(hero);
        expect(host.querySelector('[aria-busy="true"] fd-plan-hero')).toBeNull();
    });

    it('keeps the previous rows until a full first page replaces them', () => {
        const replacement = new Subject<Array<{ id: string }>>();
        const first = [{ id: 'removed' }];
        const loaded = Array.from({ length: PLAN_PAGE_SIZE }, (_, index) => ({ id: String(index) }));
        const load = vi.fn().mockReturnValueOnce(of(first)).mockReturnValueOnce(replacement);
        const pages = TestBed.runInInjectionContext(() => new RecommendationPages(() => false, load));
        TestBed.tick();
        pages.reload();
        expect(pages.rows()).toEqual(first);
        expect(pages.refreshing()).toBe(true);
        replacement.next(loaded);
        replacement.complete();
        expect(pages.rows()).toEqual(loaded);
        expect(pages.refreshing()).toBe(false);
        expect(pages.more()).toBe(true);
    });

    it('does not recreate a missing task while checking the same id again', async () => {
        const { plan, fixture, api } = setup();
        api.taskPage.mockReturnValue(of([]));
        await TestBed.inject(Router).navigate([], { queryParams: { taskId: 'removed' } });
        fixture.detectChanges();
        await fixture.whenStable();
        const host = fixture.nativeElement as HTMLElement;
        const missing = host.querySelector('fd-plan-detail .state button');
        expect(missing).toBeInstanceOf(HTMLButtonElement);
        const pending = new Subject<ClientTask[]>();
        api.taskPage.mockReturnValueOnce(pending);
        plan.detail.reload();
        fixture.detectChanges();
        expect(host.querySelector('fd-plan-detail [aria-busy="true"] .state button')).toBe(missing);
        pending.next([]);
        pending.complete();
        await fixture.whenStable();
        expect(host.querySelector('fd-plan-detail .state button')).toBe(missing);
    });
});

describe('Initial task plan', () => {
    it('retries only the failed lists after the nearest task has recovered', async () => {
        const { api, fixture, plan } = setup();
        api.taskPlan.mockReturnValueOnce(throwError(() => new Error('offline')));
        fixture.detectChanges();
        await fixture.whenStable();
        plan.nearest.reload();
        await fixture.whenStable();
        expect(plan.nearest.value()).toEqual(task);
        plan.retry();
        await fixture.whenStable();
        expect(api.taskPlan).toHaveBeenCalledOnce();
        expect(plan.tasks.rows()).toEqual([task]);
        expect(plan.dates()).toEqual([task]);
    });

    it('continues the undated list with the same filter on page two', async () => {
        const { api, fixture, plan } = setup();
        const undated = Array.from({ length: PLAN_PAGE_SIZE }, (_, i) => ({ ...task, id: entityId<'client-task'>(`undated-${i}`) }));
        api.taskPlan.mockReturnValue(of({ ...emptyPlan, nearest: task, undated }));
        fixture.detectChanges();
        await fixture.whenStable();
        plan.tasks.next();
        expect(api.taskPage).toHaveBeenCalledWith(2, { archived: false, undatedOnly: true });
        expect(plan.tasks.rows()).toHaveLength(PLAN_PAGE_SIZE + 1);
    });

    it('rechecks history when the inbox empties again', async () => {
        const { api, fixture, plan } = setup();
        api.taskPlan.mockReturnValue(of(emptyPlan));
        api.advicePage.mockReturnValue(of([]));
        fixture.detectChanges();
        await fixture.whenStable();
        api.advicePage.mockReturnValueOnce(of([advice]));
        plan.advice.reload();
        await fixture.whenStable();
        plan.advice.reload();
        await fixture.whenStable();
        expect(api.taskPage).toHaveBeenCalledWith(1, { archived: false }, 1);
        expect(plan.showLists()).toBe(true);
    });
});

describe('Task plan snapshot recovery', () => {
    it('retries a failed entry as one request and clears all section errors', async () => {
        const { api, fixture, plan } = setup();
        api.taskPlan.mockReturnValueOnce(throwError(() => new Error('offline')));
        fixture.detectChanges();
        await fixture.whenStable();
        expect(plan.tasks.failed()).toBe(true);
        expect(plan.scheduled.error()).toBeDefined();
        expect(plan.nearest.error()).toBeDefined();
        plan.retry();
        await fixture.whenStable();
        expect(api.taskPlan).toHaveBeenCalledTimes(2);
        expect(api.taskPage).not.toHaveBeenCalled();
        expect(plan.tasks.failed()).toBe(false);
        expect(plan.dates()).toEqual([task]);
        expect(plan.nearest.value()).toEqual(task);
    });

    it('shares the initial snapshot, then requests only the changed week and refreshes on return from the archive', async () => {
        const { api, fixture, plan } = setup();
        const router = TestBed.inject(Router);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(api.taskPlan).toHaveBeenCalledTimes(1);
        expect(api.taskPage).not.toHaveBeenCalled();
        expect(plan.dates()).toEqual([task]);
        expect(plan.nearest.value()).toEqual(task);
        const next = new Date(plan.week().start);
        next.setDate(next.getDate() + WEEK_LENGTH);
        plan.selectWeek(1);
        await fixture.whenStable();
        const { fromUtc, toUtc } = weekWindow(next, plan.zone());
        expect(api.getMyTasks).toHaveBeenLastCalledWith({ archived: false, fromUtc, toUtc });
        expect(api.taskPlan).toHaveBeenCalledTimes(1);
        await router.navigate([], { queryParams: { archive: '1' } });
        await fixture.whenStable();
        expect(api.taskPage).toHaveBeenCalledWith(1, { archived: true });
        api.taskPlan.mockReturnValue(of(emptyPlan));
        await router.navigate([], { queryParams: {} });
        await fixture.whenStable();
        expect(api.taskPlan).toHaveBeenCalledTimes(2);
        expect(plan.dates()).toEqual([]);
        expect(plan.nearest.value()).toBeNull();
    });
});

describe('Client plan', () => {
    it('routes dated meal tasks to the assigned diary day and keeps reopen bound to the last completion', () => {
        const { api, plan } = setup();
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const mealDate = '2026-12-30';
        const item = { ...task, mealType: 'Lunch', mealDate, requiresPhoto: true };
        plan.toggle(item);
        expect(navigate).toHaveBeenCalledWith(['/meals'], { queryParams: { dateFrom: mealDate, dateTo: mealDate, taskId: item.id } });
        expect(api.changeTaskStatus).not.toHaveBeenCalled();
        const stamp = utcInstant('2026-12-30T11:23:04.123456Z');
        plan.toggle({ ...item, status: 'Completed', statusChangedAtUtc: stamp });
        expect(api.changeTaskStatus).toHaveBeenCalledWith(item.id, 'Open', stamp);
    });

    it('does not acknowledge a list item merely because it is present', async () => {
        const { api, fixture, plan } = setup();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(plan.advice.rows()).toEqual([advice]);
        expect(api.markAsRead).not.toHaveBeenCalled();
        plan.acknowledge({ recommendationId: advice.id, lastCommentId: null });
        expect(api.markAsRead).not.toHaveBeenCalled();
        expect(adviceTitle(advice)).toBe('Lunch.');
    });
    it('acknowledges a reply that was added between opening a previously read recommendation and loading its messages', () => {
        const { api, plan } = setup();
        const visible = entityId<'recommendation-comment'>('latest');
        const read = { ...advice, isRead: true };
        plan.advice.acknowledge(read, null);
        plan.advice.acknowledge({ ...read, lastCommentId: visible }, visible);
        expect(api.markAsRead).not.toHaveBeenCalled();
        api.advicePage.mockReturnValue(of([{ ...read, lastCommentId: visible }]));
        plan.advice.acknowledge(read, visible);
        expect(api.markAsRead).toHaveBeenCalledExactlyOnceWith(advice.id, visible);
        expect(api.advicePage).toHaveBeenCalledWith(1, { recommendationId: advice.id });
    });
    it('recovers from an unsuccessful page without dropping prior rows or duplicating moved records', () => {
        const first = Array.from({ length: 12 }, (_, id) => ({ id: String(id) }));
        const load = vi
            .fn()
            .mockReturnValueOnce(of(first))
            .mockReturnValueOnce(throwError(() => new Error('offline')))
            .mockReturnValueOnce(of([{ id: '11' }, { id: '12' }]));
        const pages = TestBed.runInInjectionContext(() => new RecommendationPages(() => false, load));
        TestBed.tick();
        pages.next();
        expect(pages.failed()).toBe(true);
        expect(pages.rows()).toHaveLength(first.length);
        pages.next();
        expect(pages.rows()).toHaveLength(first.length + 1);
        expect(load).toHaveBeenLastCalledWith(false, 2);
    });
});

describe('Task controls', () => {
    it('keeps archive tasks read-only even when the detail response allows a status change', async () => {
        const { api, fixture, plan } = setup();
        await TestBed.inject(Router).navigate([], { queryParams: { archive: '1', taskId: task.id } });
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(plan.archived()).toBe(true);
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('RECOMMENDATIONS.PLAN.ARCHIVE');
        plan.toggle(task);
        expect(api.changeTaskStatus).not.toHaveBeenCalled();
    });
    it('locks only the in-flight task and ignores archived or cancelled rows', () => {
        const { api, plan } = setup();
        const result = new Subject<ClientTask>();
        api.changeTaskStatus.mockReturnValue(result);
        plan.toggle({ ...task, canChangeStatus: false });
        plan.toggle({ ...task, status: 'Cancelled' });
        expect(api.changeTaskStatus).not.toHaveBeenCalled();
        plan.toggle(task);
        plan.toggle(task);
        expect(api.changeTaskStatus).toHaveBeenCalledTimes(1);
        expect(plan.pending().has(task.id)).toBe(true);
        result.error(new Error('conflict'));
        expect(plan.pending().size).toBe(0);
    });
});

describe('Recommendation list states', () => {
    it('keeps week navigation available when the only task was completed in an earlier week', async () => {
        const { api, fixture } = setup();
        api.taskPlan.mockReturnValue(of({ ...emptyPlan, hasTasks: true }));
        api.advicePage.mockReturnValue(of([]));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('fd-task-week')).not.toBeNull();
        expect(api.taskPage).not.toHaveBeenCalled();
    });
    it('refreshes both affected lists if a linked undated task changed elsewhere', async () => {
        const { api, fixture, plan } = setup();
        const linked = { ...task, dueAtUtc: null, recommendationId: advice.id };
        api.taskPlan.mockReturnValue(of({ ...emptyPlan, hasTasks: true, nearest: linked, undated: [linked] }));
        api.taskPage.mockReturnValue(of([linked]));
        api.advicePage.mockReturnValue(of([]));
        await TestBed.inject(Router).navigate([], { queryParams: { recommendationId: advice.id } });
        fixture.detectChanges();
        await fixture.whenStable();
        expect(plan.linked.rows()).toEqual([linked]);
        api.taskPage.mockReturnValue(of([]));
        api.changeTaskStatus.mockReturnValue(throwError(() => new Error('conflict')));
        plan.toggle(linked);
        expect(plan.linked.rows()).toEqual([]);
        expect(plan.tasks.rows()).toEqual([]);
    });
    it('applies the confirmed read state to an older page that arrives late', () => {
        const result = new Subject<DietologistRecommendation[]>();
        const pages = TestBed.runInInjectionContext(
            () =>
                new RecommendationPages(
                    () => false,
                    () => result,
                ),
        );
        TestBed.tick();
        pages.patch(advice.id, { isRead: true });
        result.next([advice]);
        result.complete();
        expect(pages.rows()[0]?.isRead).toBe(true);
    });
    it.each([
        [null, 'CONNECT'],
        ['Pending', 'PENDING'],
        ['Accepted', 'READY'],
    ])('distinguishes connection status %s in an empty plan', async (status, key) => {
        const { api, fixture } = setup(status);
        api.taskPlan.mockReturnValue(of(emptyPlan));
        api.advicePage.mockReturnValue(of([]));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const page = fixture.nativeElement as HTMLElement;
        expect(page.textContent).toContain(`RECOMMENDATIONS.PLAN.${key}`);
        expect(page.querySelector('fd-advice-list, fd-task-week')).toBeNull();
    });
});

describe('Plan calendar', () => {
    it('loads a local Monday-to-Monday half-open window even across a change of year', () => {
        const sunday = new Date('2027-01-03T23:45:00');
        const week = weekWindow(sunday);
        expect(new Date(week.fromUtc)).toEqual(new Date('2026-12-28T00:00:00'));
        expect(new Date(week.toUtc)).toEqual(new Date('2027-01-04T00:00:00'));
        expect(taskDay({ ...task, dueAtUtc: utcInstant(sunday.toISOString()) }, new Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe(
            '2027-01-03',
        );
    });
    it('updates deadlines and never flags undated, archived or completed tasks', () => {
        const after = Date.parse('2026-05-01T10:00:01Z');
        expect(isOverdue(task, after)).toBe(true);
        expect(isOverdue(task, Date.parse('2026-05-01T09:59:59Z'))).toBe(false);
        expect(isOverdue({ ...task, dueAtUtc: null }, after)).toBe(false);
        expect(isOverdue({ ...task, canChangeStatus: false }, after)).toBe(false);
        expect(isOverdue({ ...task, status: 'Completed' }, after)).toBe(false);
    });
});

const sent = {
    id: entityId<'recommendation-comment'>('sent'),
    recommendationId: advice.id,
    authorUserId: task.clientUserId,
    authorFirstName: null,
    authorLastName: null,
    authorEmail: null,
    text: 'Question',
    createdAtUtc: advice.createdAtUtc,
};

describe('Recommendation notifications and page continuity', () => {
    it('does not overwrite a newer reply when overlapping acknowledgements complete out of order', async () => {
        const { api, fixture, plan } = setup();
        fixture.detectChanges();
        await fixture.whenStable();
        const first = new Subject<undefined>();
        const second = new Subject<undefined>();
        api.markAsRead.mockReturnValueOnce(first).mockReturnValueOnce(second);
        plan.advice.acknowledge(advice, null);
        plan.advice.acknowledge(advice, sent.id);
        const updated = { ...advice, lastCommentId: sent.id, lastCommentText: sent.text, lastCommentAuthorUserId: sent.authorUserId };
        api.advicePage.mockReturnValue(of([updated]));
        plan.replied(sent);
        fixture.detectChanges();
        api.advicePage.mockReturnValueOnce(of([advice]));
        first.next(undefined);
        first.complete();
        expect(plan.advice.rows()[0]?.lastCommentId).toBe(sent.id);
        api.advicePage.mockReturnValueOnce(of([advice]));
        second.next(undefined);
        second.complete();
        expect(plan.advice.rows()[0]?.lastCommentText).toBe(sent.text);
    });
    it('keeps unread status after a failed acknowledgement', async () => {
        const { api, fixture, plan } = setup();
        fixture.detectChanges();
        await fixture.whenStable();
        const error = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        api.markAsRead.mockReturnValueOnce(throwError(() => new Error('offline')));
        plan.advice.acknowledge(advice, null);
        expect(error).toHaveBeenCalledWith('RECOMMENDATIONS.MARK_READ_ERROR');
        expect(plan.advice.unread()).toBe(1);
    });
    it('keeps the continuation across a full head refresh but resets it after a short one', async () => {
        const { api, fixture, plan } = setup();
        const page = (pageNumber: number): DietologistRecommendation[] =>
            Array.from({ length: PLAN_PAGE_SIZE }, (_, i) => ({ ...advice, id: entityId<'recommendation'>(`page-${pageNumber}-${i}`) }));
        api.advicePage.mockReturnValueOnce(of(page(1))).mockReturnValueOnce(of(page(2)));
        fixture.detectChanges();
        await fixture.whenStable();
        plan.advice.next();
        const continuation = 3;
        api.advicePage.mockReturnValueOnce(of(page(1))).mockReturnValueOnce(of(page(continuation)));
        plan.replied(sent);
        expect(plan.advice.rows()).toHaveLength(2 * PLAN_PAGE_SIZE);
        plan.advice.next();
        expect(api.advicePage).toHaveBeenLastCalledWith(continuation, { archived: false });
        api.advicePage.mockReturnValueOnce(of([advice]));
        plan.replied(sent);
        expect(plan.advice.rows()).toEqual([advice]);
        expect(plan.advice.more()).toBe(false);
    });
    it('keeps the archive unchanged on a delayed reply and shows its empty state', async () => {
        const { api, fixture, plan } = setup();
        api.taskPage.mockReturnValue(of([]));
        await TestBed.inject(Router).navigate([], { queryParams: { archive: '1' } });
        fixture.detectChanges();
        await fixture.whenStable();
        const calls = api.advicePage.mock.calls.length;
        plan.replied(sent);
        expect(api.advicePage).toHaveBeenCalledTimes(calls);
        expect(plan.advice.rows()).toEqual([advice]);
        expect((fixture.nativeElement as HTMLElement).querySelector('fd-task-rows')).toBeInstanceOf(HTMLElement);
    });
    it('keeps the scheduled day independent of an absent deadline and clips only long titles', () => {
        expect(taskDay({ ...task, dueAtUtc: null }, 'UTC')).toBeNull();
        expect(adviceTitle({ ...advice, text: '  First line\nSecond line' })).toBe('First line');
        const clippedLength = 83;
        const fullLength = 100;
        expect(adviceTitle({ ...advice, text: 'M'.repeat(fullLength) })).toBe(`${'M'.repeat(clippedLength)}…`);
    });
});

describe('Plan routing and actions', () => {
    it('opens the archive and returns through its parent history entry', () => {
        const { plan, fixture } = setup();
        const router = TestBed.inject(Router);
        const location = TestBed.inject(Location);
        const back = vi.spyOn(location, 'back').mockImplementation(() => undefined);
        const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
        plan.open(null, null, true);
        expect(navigate).toHaveBeenCalledWith(expect.anything(), { state: { recommendationsParent: router.url } });
        vi.spyOn(location, 'getState').mockReturnValue({ recommendationsParent: router.url });
        plan.open();
        fixture.componentInstance['back']();
        expect(back).toHaveBeenCalledTimes(2);
    });
    it.each([true, false])('falls back to the correct list without history (archive detail=%s)', async detail => {
        const { plan } = setup();
        const router = TestBed.inject(Router);
        await router.navigate([], { queryParams: { archive: '1', taskId: detail ? task.id : null } });
        vi.spyOn(TestBed.inject(Location), 'getState').mockReturnValue({});
        const go = vi.spyOn(router, 'navigate').mockResolvedValue(true);
        plan.back();
        expect(go).toHaveBeenCalledWith(
            [],
            expect.objectContaining({ queryParams: { recommendationId: null, taskId: null, archive: detail ? '1' : null } }),
        );
    });
    it('falls back to UTC and reissues the nearest task request when retrying', async () => {
        const { plan, fixture, api } = setup('Accepted', 'Bad/Zone');
        expect(plan.zone()).toBe('UTC');
        expect(plan.selectedTitle()).toBe('');
        fixture.detectChanges();
        await fixture.whenStable();
        api.taskPage.mockClear();
        plan.retry();
        await fixture.whenStable();
        expect(api.taskPage).toHaveBeenCalledWith(1, expect.objectContaining({ openOnly: true }), 1);
        const tour = vi.spyOn(TestBed.inject(FdTourService), 'start').mockReturnValue(true);
        fixture.componentInstance['startTour']();
        expect(tour).toHaveBeenCalledWith(expect.anything(), { force: true });
    });
    it('presents a missing task as unavailable even with a valid nearest task', async () => {
        const { plan, fixture, api } = setup();
        api.taskPage.mockImplementation((_page, filter) => of(filter.taskId === undefined ? [task] : []));
        await TestBed.inject(Router).navigate([], { queryParams: { taskId: 'removed' } });
        fixture.detectChanges();
        await fixture.whenStable();
        expect(plan.detail.value()).toBeNull();
    });
});

describe('Calendar and linked task refresh', () => {
    it('changes the weekly window from a day and sorts tasks with and without deadlines', async () => {
        const { plan, fixture, api } = setup();
        const router = TestBed.inject(Router);
        const untimed: ClientTask = {
            ...task,
            id: entityId<'client-task'>('untimed'),
            mealDate: '2026-05-01',
            dueAtUtc: null,
            title: 'Any time',
        };
        const later = { ...task, id: entityId<'client-task'>('later'), dueAtUtc: utcInstant('2026-05-01T17:00:00Z') };
        api.getMyTasks.mockReturnValue(
            of([task, untimed, { ...untimed, id: entityId<'client-task'>('extra'), title: 'Another task' }, later]),
        );
        api.taskPage.mockReturnValue(of([untimed]));
        await router.navigate([], { queryParams: { day: '2026-05-01' } });
        fixture.detectChanges();
        await fixture.whenStable();
        const host = fixture.nativeElement as HTMLElement;
        const toggle = Array.from(host.querySelectorAll('fd-task-week button')).find(button =>
            button.textContent.includes('RECOMMENDATIONS.PLAN.WEEK'),
        );
        if (!(toggle instanceof HTMLButtonElement)) {
            throw new Error('Missing week switch');
        }
        toggle.click();
        await fixture.whenStable();
        expect(plan.day()).toBeNull();
        expect(router.url).toContain('week=2026-04-27');
        const text = host.querySelector('fd-task-week')?.textContent ?? '';
        expect(text).toContain(untimed.title);
        expect(text.indexOf(untimed.title)).toBeLessThan(text.indexOf(task.title));
    });
    it('recovers linked task rows even when the old task had no recommendation id', async () => {
        const { plan, fixture, api } = setup();
        api.advicePage.mockReturnValue(of([]));
        await TestBed.inject(Router).navigate([], { queryParams: { recommendationId: advice.id } });
        fixture.detectChanges();
        await fixture.whenStable();
        expect(plan.linked.rows()).toEqual([task]);
        api.changeTaskStatus.mockReturnValue(throwError(() => new Error('conflict')));
        api.taskPage.mockReturnValue(of([]));
        plan.toggle(task);
        expect(plan.linked.rows()).toEqual([]);
    });
});

describe('Task description sizing', () => {
    it.each([true, false])('remeasures after rendering and cleans up (observer support=%s)', async supported => {
        const observe = vi.fn();
        const disconnect = vi.fn();
        class Observer {
            public observe = observe;
            public disconnect = disconnect;
        }
        vi.stubGlobal('ResizeObserver', supported ? Observer : undefined);
        try {
            const { fixture, api, plan } = setup();
            const long = { ...task, details: 'A long description of the meal.' };
            api.taskPlan.mockReturnValue(of({ ...emptyPlan, hasTasks: true, nearest: long }));
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
            const hero = fixture.debugElement.query(By.directive(PlanHeroComponent)).componentInstance as PlanHeroComponent;
            const description = (fixture.nativeElement as HTMLElement).querySelector('fd-plan-hero p');
            expect(description?.textContent).toBe(long.details);
            if (supported) {
                expect(observe).toHaveBeenCalledWith(description);
            }
            plan.nearest.set(null);
            fixture.detectChanges();
            expect(hero['doctor']()).toBe('');
            if (supported) {
                expect(disconnect).toHaveBeenCalled();
            }
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
