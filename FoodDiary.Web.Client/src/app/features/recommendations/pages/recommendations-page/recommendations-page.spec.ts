import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { UserService } from '../../../../shared/api/user.service';
import type { ClientTask, DietologistRecommendation } from '../../../../shared/models/dietologist.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { DIETOLOGIST_RELATIONSHIP_ACTIONS } from '../../../dietologist/contracts/relationship-actions';
import { RecommendationDraftsFacade } from '../../lib/recommendation-drafts.facade';
import { RecommendationPages } from '../../lib/recommendation-pages';
import { adviceTitle, isOverdue, taskDay, weekWindow } from '../../lib/recommendation-view';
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

class PlanApiStub {
    public readonly advicePage = vi.fn(() => of([advice]));
    public readonly taskPage = vi.fn<RecommendationsFacade['taskPage']>(() => of([task]));
    public readonly getMyTasks = vi.fn(() => of([task]));
    public readonly markAsRead = vi.fn(() => of(undefined));
    public readonly changeTaskStatus = vi.fn(() => of(task));
}
function setup(status: string | null = 'Accepted'): {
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
            { provide: UserService, useValue: { user: vi.fn(() => null) } },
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
        api.taskPage.mockImplementation((_page, filter) =>
            of(
                filter.archived === false && filter.openOnly !== true && filter.undatedOnly !== true
                    ? [{ ...task, status: 'Completed' as const }]
                    : [],
            ),
        );
        api.getMyTasks.mockReturnValue(of([]));
        api.advicePage.mockReturnValue(of([]));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector('fd-task-week')).not.toBeNull();
    });
    it('refreshes both affected lists if a linked undated task changed elsewhere', async () => {
        const { api, fixture, plan } = setup();
        const linked = { ...task, dueAtUtc: null, recommendationId: advice.id };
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
        api.taskPage.mockReturnValue(of([]));
        api.getMyTasks.mockReturnValue(of([]));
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
