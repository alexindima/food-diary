import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, Subject } from 'rxjs';
import { assert, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { AuthService } from '../../services/auth.service';
import { UserService } from '../../shared/api/user.service';
import { SessionEventsService } from '../../shared/auth/session-events.service';
import type { DietologistRecommendation, RecommendationComment } from '../../shared/models/dietologist.data';
import { utcInstant } from '../../shared/models/semantics/date-value';
import { entityId } from '../../shared/models/semantics/entity-id';
import { DIETOLOGIST_RELATIONSHIP_ACTIONS } from '../dietologist/contracts/relationship-actions';
import { PLAN_PAGE_SIZE } from './lib/recommendation-page-size';
import { RecommendationsFacade } from './lib/recommendations.facade';
import recommendationsRoutes from './recommendations.routes';

const advice: DietologistRecommendation = {
    id: entityId<'recommendation'>('dinner'),
    dietologistUserId: entityId<'user'>('doctor'),
    dietologistFirstName: null,
    dietologistLastName: null,
    createdAtUtc: utcInstant('2026-05-01T18:00:00Z'),
    text: 'Dinner plan',
    readAtUtc: null,
    isRead: true,
    canComment: true,
};
const reply: RecommendationComment = {
    id: entityId<'recommendation-comment'>('reply'),
    recommendationId: advice.id,
    authorUserId: entityId<'user'>('client'),
    authorFirstName: null,
    authorLastName: null,
    authorEmail: null,
    text: 'Is this enough?',
    createdAtUtc: utcInstant('2026-05-02T18:00:00Z'),
};
const discussion = `/recommendations?recommendationId=${advice.id}`;
const diary = '/meals?dateFrom=2026-05-02&dateTo=2026-05-02';

async function openDiscussionAsync(inFirstPage = false): Promise<{
    harness: RouterTestingHarness;
    owner: WritableSignal<string>;
    pending: Subject<RecommendationComment>;
    createComment: ReturnType<typeof vi.fn>;
    feed: DietologistRecommendation[];
}> {
    const owner = signal('client');
    const pending = new Subject<RecommendationComment>();
    const createComment = vi.fn(() => pending);
    const feed = Array.from({ length: PLAN_PAGE_SIZE }, (_, index) => ({
        ...advice,
        id: entityId<'recommendation'>(String(index)),
        text: `Other ${index}`,
    }));
    if (inFirstPage) {
        feed.splice(1, 1, advice);
    }
    const advicePage = vi.fn<RecommendationsFacade['advicePage']>((page, filter) => {
        if (filter.recommendationId !== undefined) {
            return of([advice]);
        }
        return of(filter.unreadOnly === true ? [] : feed.slice((page - 1) * PLAN_PAGE_SIZE, page * PLAN_PAGE_SIZE));
    });
    TestBed.configureTestingModule({
        providers: [
            provideRouter([
                { path: 'recommendations', children: recommendationsRoutes },
                { path: 'meals', children: [] },
            ]),
            provideTranslateTesting(),
            { provide: AuthService, useValue: { getUserId: owner } },
            { provide: UserService, useValue: { user: vi.fn(() => null) } },
            { provide: DIETOLOGIST_RELATIONSHIP_ACTIONS, useValue: { getRelationship: vi.fn(() => of({ status: 'Accepted' })) } },
            {
                provide: RecommendationsFacade,
                useValue: {
                    advicePage,
                    createComment,
                    taskPage: vi.fn(() => of([])),
                    taskPlan: vi.fn(() => of({ nearest: null, hasTasks: false, undated: [], scheduled: [] })),
                    getMyTasks: vi.fn(() => of([])),
                    getCommentPage: vi.fn(() => of({ data: [], page: 1, totalPages: 1 })),
                },
            },
        ],
    });
    const harness = await RouterTestingHarness.create(discussion);
    const input = composer(harness);
    input.value = reply.text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    harness.detectChanges();
    return { harness, owner, pending, createComment, feed };
}

function composer(harness: RouterTestingHarness): HTMLTextAreaElement {
    TestBed.tick();
    harness.detectChanges();
    const input = harness.routeNativeElement?.querySelector('.composer textarea');
    assert.instanceOf(input, HTMLTextAreaElement);
    return input;
}

function send(harness: RouterTestingHarness): void {
    const button = harness.routeNativeElement?.querySelector('.composer button');
    assert.instanceOf(button, HTMLButtonElement);
    button.click();
    harness.detectChanges();
}

describe('Returning to a recommendation from the diary', () => {
    it('restores the unsent reply only for the same account', async () => {
        const { harness, owner } = await openDiscussionAsync();
        await harness.navigateByUrl(diary);
        await harness.navigateByUrl(discussion);
        expect(composer(harness).value).toBe(reply.text);
        await harness.navigateByUrl(diary);
        owner.set('other');
        await harness.navigateByUrl(discussion);
        expect(composer(harness).value).toBe('');
    });

    it('keeps one send across navigation and moves an older linked discussion to the top', async () => {
        const { harness, createComment, pending, feed } = await openDiscussionAsync();
        send(harness);
        await harness.navigateByUrl(diary);
        expect(pending.observed).toBe(true);
        await harness.navigateByUrl(discussion);
        expect(composer(harness).disabled).toBe(true);
        send(harness);
        expect(createComment).toHaveBeenCalledOnce();
        feed.unshift({ ...advice, lastCommentId: reply.id, lastCommentText: reply.text, commentCount: 1 });
        pending.next(reply);
        pending.complete();
        expect(composer(harness).value).toBe('');
        expect(harness.routeNativeElement?.querySelectorAll('.messages article')).toHaveLength(1);
        await harness.navigateByUrl('/recommendations');
        const rows = harness.routeNativeElement?.querySelectorAll('.advice');
        expect(rows).toHaveLength(PLAN_PAGE_SIZE + 1);
        expect(rows?.[0]?.textContent).toContain(reply.text);
        const more = harness.routeNativeElement?.querySelector('fd-advice-list fd-ui-button button');
        assert.instanceOf(more, HTMLButtonElement);
        more.click();
        harness.detectChanges();
        expect(harness.routeNativeElement?.querySelectorAll('.advice')).toHaveLength(PLAN_PAGE_SIZE + 1);
        expect(harness.routeNativeElement?.querySelector('fd-advice-list fd-ui-button')).toBeNull();
    });

    it('moves an existing conversation to the first row without duplicating it or incrementing the count twice', async () => {
        const { harness, pending, feed } = await openDiscussionAsync(true);
        expect(harness.routeNativeElement?.querySelectorAll('.advice')[1]?.textContent).toContain(advice.text);
        send(harness);
        feed.splice(1, 1);
        feed.unshift({ ...advice, lastCommentId: reply.id, lastCommentText: reply.text, commentCount: 1 });
        pending.next(reply);
        pending.complete();
        harness.detectChanges();
        const rows = harness.routeNativeElement?.querySelectorAll('.advice');
        expect(rows).toHaveLength(PLAN_PAGE_SIZE);
        const first = rows?.[0];
        assert.instanceOf(first, HTMLButtonElement);
        expect(first.textContent).toContain(reply.text);
        expect(first.querySelector('.meta fd-ui-icon')?.nextSibling?.textContent?.trim()).toBe('1');
    });

    it('restores the failed message when the request fails in the diary', async () => {
        const { harness, pending } = await openDiscussionAsync();
        send(harness);
        await harness.navigateByUrl(diary);
        pending.error(new Error('offline'));
        await harness.navigateByUrl(discussion);
        expect(composer(harness).value).toBe(reply.text);
        expect(harness.routeNativeElement?.textContent).toContain('RECOMMENDATIONS.DISCUSSION.SAVE_ERROR');
    });

    it('cancels pending work at logout even if the same client signs in again while away', async () => {
        const { harness, pending } = await openDiscussionAsync();
        send(harness);
        await harness.navigateByUrl(diary);
        expect(pending.observed).toBe(true);
        TestBed.inject(SessionEventsService).notifySessionEnded();
        expect(pending.observed).toBe(false);
        await harness.navigateByUrl(discussion);
        expect(composer(harness).value).toBe('');
        expect(composer(harness).disabled).toBe(false);
    });
});
