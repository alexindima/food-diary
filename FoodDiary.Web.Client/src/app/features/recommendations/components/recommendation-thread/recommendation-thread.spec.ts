import { DestroyRef, signal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../../testing/async-testing';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import type { DietologistRecommendation, RecommendationComment } from '../../../../shared/models/dietologist.data';
import type { PageOf } from '../../../../shared/models/page-of.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { RecommendationDraftsFacade } from '../../lib/recommendation-drafts.facade';
import { RecommendationsFacade } from '../../lib/recommendations.facade';
import { RecommendationThreadComponent } from './recommendation-thread';

let facade: {
    getCommentPage: ReturnType<typeof vi.fn>;
    getComments: ReturnType<typeof vi.fn>;
    createComment: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
    facade = {
        getCommentPage: vi.fn(() => of(commentPage([]))),
        getComments: vi.fn(() => of([createComment()])),
        createComment: vi.fn(() => of(createComment({ id: entityId<'recommendation-comment'>('new-comment'), text: 'Thanks' }))),
    };
});

describe('RecommendationThreadComponent', () => {
    it('loads the discussion in chronological API order', () => {
        const fixture = createComponent();

        expect(facade.getComments).toHaveBeenCalledWith('recommendation-1');
        expect(fixture.componentInstance['comments']()).toEqual([createComment()]);
        expect(fixture.componentInstance['loading']()).toBe(false);
    });

    it('posts a trimmed message and appends the confirmed response', () => {
        const fixture = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        const textarea = host.querySelector('textarea');
        const send = Array.from(host.querySelectorAll('button')).find(
            button => button.getAttribute('aria-label') === 'RECOMMENDATIONS.DISCUSSION.SEND',
        );
        if (textarea === null || send === undefined) {
            throw new Error('Expected the recommendation comment form.');
        }

        textarea.value = '  Thanks  ';
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        send.click();
        fixture.detectChanges();

        expect(facade.createComment).toHaveBeenCalledWith('recommendation-1', { text: 'Thanks' });
        expect(host.textContent).toContain('Thanks');
        expect(textarea.value).toBe('');
    });

    it('hides the empty state on load failure and restores messages after retry', () => {
        facade.getComments.mockReturnValueOnce(throwError(() => new Error('failed')));
        const fixture = createComponent();
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).not.toContain('RECOMMENDATIONS.DISCUSSION.EMPTY');
        expect(host.textContent).toContain('RECOMMENDATIONS.DISCUSSION.LOAD_ERROR');

        fixture.componentInstance['retryLoad']();
        fixture.detectChanges();
        expect(host.textContent).toContain('Please clarify');
        expect(fixture.componentInstance['loadFailed']()).toBe(false);
        expect(fixture.componentInstance['errorKey']()).toBeNull();
    });

    it('keeps the draft and exposes an error when posting fails', () => {
        facade.createComment.mockReturnValueOnce(throwError(() => new Error('failed')));
        const fixture = createComponent();
        fixture.componentInstance['draft'].set('Question');

        fixture.componentInstance['submit']();

        expect(fixture.componentInstance['draft']()).toBe('Question');
        expect(fixture.componentInstance['errorKey']()).toBe('RECOMMENDATIONS.DISCUSSION.SAVE_ERROR');
    });
});

describe('RecommendationThreadComponent thread ownership', () => {
    it.each(['success', 'error'] as const)('keeps a late post %s out of the newly selected thread', async outcome => {
        const sending = new Subject<RecommendationComment>();
        facade.createComment.mockReturnValueOnce(sending);
        const fixture = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        const textarea = host.querySelector('textarea');
        const send = [...host.querySelectorAll('button')].find(
            button => button.getAttribute('aria-label') === 'RECOMMENDATIONS.DISCUSSION.SEND',
        );
        if (textarea === null || send === undefined) {
            throw new Error('Expected the recommendation comment form.');
        }
        textarea.value = 'Reply to the first thread';
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        send.click();
        expect(facade.createComment).toHaveBeenCalledWith('recommendation-1', { text: 'Reply to the first thread' });

        const loading = new Subject<RecommendationComment[]>();
        facade.getComments.mockReturnValueOnce(loading);
        fixture.componentRef.setInput('recommendationId', 'recommendation-2');
        fixture.detectChanges();
        expect(fixture.componentInstance['comments']()).toEqual([]);
        expect(host.textContent).not.toContain('Please clarify');
        if (outcome === 'success') {
            sending.next(createComment({ text: 'Late reply' }));
            sending.complete();
        } else {
            sending.error(new Error('Previous thread unavailable'));
        }
        loading.next([createComment({ text: 'New thread' })]);
        loading.complete();
        await waitForAsyncTasksAsync();
        fixture.detectChanges();

        expect(host.textContent).toContain('New thread');
        expect(host.textContent).not.toContain('Late reply');
        expect(host.textContent).not.toContain('RECOMMENDATIONS.DISCUSSION.SAVE_ERROR');
    });
});

describe('RecommendationThreadComponent composer lifecycle', () => {
    it('locks the composer until the initial discussion loads so its response cannot overwrite a new post', async () => {
        const pending = new Subject<RecommendationComment[]>();
        facade.getComments.mockReturnValueOnce(pending);
        const fixture = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        fixture.componentInstance['draft'].set('Question');
        fixture.detectChanges();

        expect(host.querySelector<HTMLTextAreaElement>('textarea')?.disabled).toBe(true);
        fixture.componentInstance['submit']();
        expect(facade.createComment).not.toHaveBeenCalled();

        pending.next([createComment()]);
        pending.complete();
        await waitForAsyncTasksAsync();
        fixture.detectChanges();

        expect(host.querySelector<HTMLTextAreaElement>('textarea')?.disabled).toBe(false);
        fixture.componentInstance['submit']();
        expect(facade.createComment).toHaveBeenCalledOnce();
    });

    it('keeps posting unavailable after a load failure until retry succeeds', () => {
        facade.getComments.mockReturnValueOnce(throwError(() => new Error('load failed')));
        const fixture = createComponent();
        fixture.componentInstance['draft'].set('Question');
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;

        expect(host.querySelector<HTMLTextAreaElement>('textarea')?.disabled).toBe(true);
        fixture.componentInstance['submit']();
        expect(facade.createComment).not.toHaveBeenCalled();

        fixture.componentInstance['retryLoad']();
        fixture.detectChanges();

        expect(host.querySelector<HTMLTextAreaElement>('textarea')?.disabled).toBe(false);
        expect(fixture.componentInstance['draft']()).toBe('Question');
    });

    it('locks the pending message and restores it for retry when sending fails', () => {
        const pending = new Subject<RecommendationComment>();
        facade.createComment.mockReturnValueOnce(pending);
        const fixture = createComponent();
        fixture.componentInstance['draft'].set('Keep this message');

        fixture.componentInstance['submit']();
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;

        expect(host.querySelector<HTMLTextAreaElement>('textarea')?.disabled).toBe(true);
        fixture.componentInstance['submit']();
        expect(facade.createComment).toHaveBeenCalledOnce();

        pending.error(new Error('send failed'));
        fixture.detectChanges();

        expect(host.querySelector<HTMLTextAreaElement>('textarea')?.disabled).toBe(false);
        expect(fixture.componentInstance['draft']()).toBe('Keep this message');
    });
});

describe('RecommendationThreadComponent client discussions', () => {
    it('only lifts a full leading sentence into a heading without repeating or truncating the advice', () => {
        const { fixture, host } = createClientView();
        const item = { ...recommendation('recommendation-1'), text: 'Lunch at work.\nPack the leftovers.' };
        fixture.componentRef.setInput('recommendation', item);
        fixture.componentRef.setInput('titleText', 'Lunch at work.');
        fixture.detectChanges();
        expect(host.querySelector('h3')?.textContent).toBe('Lunch at work.');
        expect(host.querySelector('p.bubble')?.textContent).toBe('Pack the leftovers.');
        fixture.componentRef.setInput('titleText', 'Lunch at…');
        fixture.detectChanges();
        expect(host.querySelector('p.bubble')?.textContent).toBe(item.text);
        expect(facade.getCommentPage).toHaveBeenCalledOnce();
    });

    it('opens only after the newest page has rendered and keeps earlier replies in order across overlaps', async () => {
        const latest = createComment({ id: entityId<'recommendation-comment'>('latest'), text: 'Newest' });
        const earlier = createComment({ id: entityId<'recommendation-comment'>('earlier'), text: 'Earlier' });
        const oldest = createComment({ id: entityId<'recommendation-comment'>('oldest'), text: 'Oldest' });
        const pending = new Subject<PageOf<RecommendationComment>>();
        facade.getCommentPage.mockReturnValueOnce(pending).mockReturnValueOnce(of(commentPage([earlier, oldest], 2, 2)));
        const { fixture, opened, host } = createClientView();
        expect(facade.getCommentPage).toHaveBeenCalledWith('recommendation-1', 1);
        expect(opened).not.toHaveBeenCalled();
        expect(host.querySelector('fd-skeleton')).not.toBeNull();
        pending.next(commentPage([latest, earlier], 1, 2));
        pending.complete();
        await waitForAsyncTasksAsync();
        fixture.detectChanges();
        expect(opened).toHaveBeenCalledExactlyOnceWith({ recommendationId: 'recommendation-1', lastCommentId: latest.id });
        host.querySelector<HTMLButtonElement>('.older button')?.click();
        fixture.detectChanges();
        expect(facade.getCommentPage).toHaveBeenLastCalledWith('recommendation-1', 2);
        expect([...host.querySelectorAll('article p')].map(node => node.textContent.trim())).toEqual(['Oldest', 'Earlier', 'Newest']);
        expect(host.querySelector('.older')).toBeNull();
        expect(opened).toHaveBeenCalledOnce();
    });

    it('does not signal an open on an error and hides the composer for archived conversations', () => {
        facade.getCommentPage.mockReturnValueOnce(throwError(() => new Error('offline')));
        const { fixture, opened, host } = createClientView(false);
        expect(opened).not.toHaveBeenCalled();
        expect(host.querySelector('textarea')).toBeNull();
        expect(host.textContent).toContain('RECOMMENDATIONS.DISCUSSION.READ_ONLY');
        fixture.componentInstance['retryLoad']();
        fixture.detectChanges();
        expect(opened).toHaveBeenCalledExactlyOnceWith({ recommendationId: 'recommendation-1', lastCommentId: null });
        fixture.componentInstance['draft'].set('Unavailable');
        fixture.componentInstance['submit']();
        expect(facade.createComment).not.toHaveBeenCalled();
    });
});

describe('RecommendationThreadComponent timeline', () => {
    it('groups replies by local day and exposes the time and author for each message', async () => {
        const late = createComment({ createdAtUtc: utcInstant(new Date('2026-07-23T23:59:00').toISOString()) });
        const midnight = createComment({
            id: entityId<'recommendation-comment'>('midnight'),
            authorUserId: entityId<'user'>('dietitian'),
            createdAtUtc: utcInstant(new Date('2026-07-24T00:01:00').toISOString()),
        });
        const morning = createComment({
            id: entityId<'recommendation-comment'>('morning'),
            createdAtUtc: utcInstant(new Date('2026-07-24T10:30:00').toISOString()),
        });
        facade.getCommentPage.mockReturnValueOnce(of(commentPage([morning, midnight, late])));
        const { fixture, host } = createClientView();
        fixture.detectChanges();
        const dates = (): string[] => [...host.querySelectorAll('.day:not([hidden])')].map(day => day.textContent.trim());
        expect(dates()).toEqual(['July 23, 2026', 'July 24, 2026']);
        await firstValueFrom(TestBed.inject(TranslateService).use('ru'));
        fixture.detectChanges();
        expect(dates()).toHaveLength(2);
        expect(dates()[0]).toContain('23 июля');
        expect(dates()[1]).toContain('24 июля');
        expect([...host.querySelectorAll('article time')].map(time => time.textContent.trim())).toEqual(['23:59', '00:01', '10:30']);
        expect(host.querySelector('article time')?.closest('.fd-visually-hidden-focusable')).toBeNull();
        expect([...host.querySelectorAll('article')].map(row => row.classList.contains('own'))).toEqual([true, false, true]);
    });

    it('keeps provider-side author and full timestamp visible without client day headings', () => {
        const fixture = createComponent();
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.day:not([hidden])')).toBeNull();
        expect(host.querySelector('article strong')?.textContent).toContain('Ada Lovelace');
        expect(host.querySelector('article time')?.textContent).toContain('/26');
    });

    it('signals the newest rendered message even when the selected advice still says it has been read', async () => {
        const pending = new Subject<PageOf<RecommendationComment>>();
        facade.getCommentPage.mockReturnValueOnce(pending);
        const { fixture, opened } = createClientView();
        const previous = createComment();
        const advice = { ...recommendation('recommendation-1'), isRead: true, hasUnreadReplies: false, lastCommentId: previous.id };
        fixture.componentRef.setInput('recommendation', advice);
        fixture.detectChanges();
        expect(opened).not.toHaveBeenCalled();
        const latest = createComment({
            id: entityId<'recommendation-comment'>('latest'),
            authorUserId: advice.dietologistUserId,
        });
        pending.next(commentPage([latest, previous]));
        pending.complete();
        await waitForAsyncTasksAsync();
        fixture.detectChanges();
        expect(opened).toHaveBeenCalledExactlyOnceWith({ recommendationId: advice.id, lastCommentId: latest.id });
    });
});

describe('RecommendationThreadComponent client drafts', () => {
    it('restores each local draft when returning to the discussion and forgets every draft on account change', () => {
        const { fixture, owner, host, drafts } = createClientView();
        const input = host.querySelector('textarea');
        if (input === null) {
            throw new Error('Expected a reply composer');
        }
        input.value = 'Lunch question';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        fixture.componentRef.setInput('recommendation', recommendation('second'));
        fixture.detectChanges();
        expect(input.value).toBe('');
        fixture.componentInstance['draft'].set('Breakfast');
        fixture.detectChanges();
        expect([...drafts.draftIds()]).toEqual(['recommendation-1', 'second']);
        fixture.componentRef.setInput('recommendation', recommendation('recommendation-1'));
        fixture.detectChanges();
        expect(input.value).toBe('Lunch question');
        owner.set('other');
        fixture.detectChanges();
        expect(input.value).toBe('');
        expect(drafts.draftIds().size).toBe(0);
    });

    it('preserves a pending reply when the mobile detail closes and prevents duplicate submission on return', async () => {
        const pending = new Subject<RecommendationComment>();
        facade.createComment.mockReturnValueOnce(pending);
        const { fixture, drafts } = createClientView();
        const onDetached = vi.fn();
        drafts.detachedReplies.subscribe(onDetached);
        fixture.componentInstance['draft'].set('Lunch question');
        fixture.componentInstance['submit']();
        fixture.destroy();
        const next = TestBed.createComponent(RecommendationThreadComponent);
        next.componentRef.setInput('recommendation', recommendation('recommendation-1'));
        next.detectChanges();
        next.componentInstance['submit']();
        expect(facade.createComment).toHaveBeenCalledOnce();
        pending.next(createComment({ text: 'Lunch question' }));
        pending.complete();
        await waitForAsyncTasksAsync();
        next.detectChanges();
        expect(next.componentInstance['draft']()).toBe('');
        expect(next.componentInstance['comments']()).toHaveLength(1);
        expect(drafts.draftIds().size).toBe(0);
        expect(onDetached).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ text: 'Lunch question' }));
    });

    it('does not transfer stale page responses or posts into another discussion', () => {
        const send = new Subject<RecommendationComment>();
        const previous = new Subject<PageOf<RecommendationComment>>();
        facade.getCommentPage.mockReturnValueOnce(of(commentPage([createComment()], 1, 2))).mockReturnValueOnce(previous);
        facade.createComment.mockReturnValueOnce(send);
        const { fixture, host, replied } = createClientView();
        host.querySelector<HTMLButtonElement>('.older button')?.click();
        fixture.componentInstance['draft'].set('Late reply');
        fixture.componentInstance['submit']();
        fixture.componentRef.setInput('recommendation', recommendation('second'));
        fixture.detectChanges();
        previous.next(commentPage([createComment({ text: 'Older reply' })], 2, 2));
        send.next(createComment({ text: 'Late reply' }));
        fixture.detectChanges();
        expect(host.textContent).not.toContain('Older reply');
        expect(host.textContent).not.toContain('Late reply');
        expect(replied).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ recommendationId: 'recommendation-1' }));
    });
});

describe('RecommendationThreadComponent account isolation', () => {
    it('discards a previous account’s response even on a conversation with the same ID', () => {
        const pending = new Subject<RecommendationComment>();
        facade.createComment.mockReturnValueOnce(pending);
        const { fixture, owner, drafts, replied } = createClientView();
        fixture.componentInstance['draft'].set('Private message');
        fixture.componentInstance['submit']();
        owner.set('other');
        fixture.detectChanges();
        const detached = vi.fn();
        drafts.detachedReplies.subscribe(detached);
        pending.next(createComment({ text: 'Private message' }));
        pending.complete();
        fixture.detectChanges();
        expect(fixture.componentInstance['draft']()).toBe('');
        expect(fixture.componentInstance['comments']()).toEqual([]);
        expect(replied).not.toHaveBeenCalled();
        expect(detached).not.toHaveBeenCalled();
    });
});

function recommendation(id: string): DietologistRecommendation {
    return {
        id: entityId<'recommendation'>(id),
        dietologistUserId: entityId<'user'>('dietitian'),
        dietologistFirstName: 'Anna',
        dietologistLastName: 'Smith',
        text: 'Lunch at work',
        isRead: false,
        createdAtUtc: utcInstant('2026-07-24T07:00:00Z'),
        readAtUtc: null,
    };
}

function commentPage(data: RecommendationComment[], page = 1, totalPages = 1): PageOf<RecommendationComment> {
    return { data, limit: 20, totalItems: data.length, page, totalPages };
}

function createClientView(canComment = true): {
    fixture: ComponentFixture<RecommendationThreadComponent>;
    owner: ReturnType<typeof signal<string>>;
    drafts: RecommendationDraftsFacade;
    host: HTMLElement;
    opened: ReturnType<typeof vi.fn>;
    replied: ReturnType<typeof vi.fn>;
} {
    const owner = signal('client');
    TestBed.configureTestingModule({
        imports: [RecommendationThreadComponent],
        providers: [
            provideTranslateTesting(),
            RecommendationDraftsFacade,
            { provide: AuthService, useValue: { getUserId: owner } },
            { provide: RecommendationsFacade, useValue: facade },
        ],
    });
    const fixture = TestBed.createComponent(RecommendationThreadComponent);
    const opened = vi.fn();
    const replied = vi.fn();
    fixture.componentRef.setInput('recommendation', recommendation('recommendation-1'));
    fixture.componentRef.setInput('canComment', canComment);
    fixture.componentInstance.opened.subscribe(opened);
    fixture.componentInstance.replied.subscribe(replied);
    fixture.detectChanges();
    return {
        fixture,
        opened,
        replied,
        owner,
        host: fixture.nativeElement as HTMLElement,
        drafts: TestBed.inject(RecommendationDraftsFacade),
    };
}

function createComponent(): ComponentFixture<RecommendationThreadComponent> {
    TestBed.configureTestingModule({
        imports: [RecommendationThreadComponent],
        providers: [provideTranslateTesting(), { provide: RecommendationsFacade, useValue: facade }],
    });
    const fixture = TestBed.createComponent(RecommendationThreadComponent);
    fixture.componentRef.setInput('recommendationId', 'recommendation-1');
    fixture.detectChanges();
    return fixture;
}

function createComment(overrides: Partial<RecommendationComment> = {}): RecommendationComment {
    return {
        id: entityId<'recommendation-comment'>('comment-1'),
        recommendationId: entityId<'recommendation'>('recommendation-1'),
        authorUserId: entityId<'user'>('user-1'),
        authorFirstName: 'Ada',
        authorLastName: 'Lovelace',
        authorEmail: 'ada@example.com',
        text: 'Please clarify',
        createdAtUtc: utcInstant('2026-07-24T07:00:00Z'),
        ...overrides,
    };
}

describe('Conversation history and ownership', () => {
    it('keeps a failed earlier page retryable and blocks duplicate reads while loading', () => {
        const totalPages = 3;
        const retry = new Subject<PageOf<RecommendationComment>>();
        const latest = createComment();
        const older = createComment({ id: entityId<'recommendation-comment'>('old'), text: 'Earlier' });
        facade.getCommentPage
            .mockReturnValueOnce(of(commentPage([latest], 1, totalPages)))
            .mockReturnValueOnce(retry)
            .mockReturnValueOnce(of(commentPage([older], 2, totalPages)));
        const { fixture } = createClientView();
        const messages = fixture.componentInstance['messages'];
        messages.loadEarlier();
        messages.loadEarlier();
        expect(facade.getCommentPage).toHaveBeenCalledTimes(2);
        retry.error(new Error('offline'));
        expect(messages.earlier()).toMatchObject({ failed: true, loading: false, next: 2 });
        messages.loadEarlier();
        expect(messages.comments()).toEqual([older, latest]);
        expect(messages.earlier()).toMatchObject({ failed: false, next: 3 });
    });
    it('does not apply a previous conversation’s page error after navigating', () => {
        const pending = new Subject<PageOf<RecommendationComment>>();
        facade.getCommentPage.mockReturnValueOnce(of(commentPage([createComment()], 1, 2))).mockReturnValueOnce(pending);
        const { fixture } = createClientView();
        const messages = fixture.componentInstance['messages'];
        messages.loadEarlier();
        fixture.componentRef.setInput('recommendation', recommendation('next'));
        fixture.detectChanges();
        pending.error(new Error('offline'));
        expect(messages.earlier()).toMatchObject({ failed: false, next: null });
    });
    it('uses dietitian ownership for comments and never confirms a hidden discussion', () => {
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        try {
            const item = recommendation('recommendation-1');
            const own = createComment({ authorUserId: item.dietologistUserId, authorFirstName: null, authorLastName: null });
            facade.getCommentPage.mockReturnValue(of(commentPage([own])));
            const { fixture, opened } = createClientView();
            fixture.componentRef.setInput('dietitian', true);
            fixture.detectChanges();
            expect(fixture.componentInstance['rows']()).toMatchObject([{ own: true, name: null }]);
            expect(opened).not.toHaveBeenCalled();
            hidden.mockReturnValue(false);
            document.dispatchEvent(new Event('visibilitychange'));
            fixture.detectChanges();
            expect(opened).toHaveBeenCalledWith({ recommendationId: item.id, lastCommentId: own.id });
        } finally {
            hidden.mockRestore();
        }
    });
    it('clears the introduction when navigating out of a thread without a replacement id', () => {
        const { fixture } = createClientView();
        fixture.componentRef.setInput('recommendation', undefined);
        fixture.detectChanges();
        expect(fixture.componentInstance['introduction']()).toEqual({ body: '', heading: '' });
        expect(facade.getComments).toHaveBeenLastCalledWith('');
    });
    it('blocks a duplicate delivery and ignores errors from an earlier account', () => {
        const result = new Subject<RecommendationComment>();
        facade.createComment.mockReturnValue(result);
        const { drafts, owner, fixture } = createClientView();
        const id = createComment().recommendationId;
        const notify = vi.fn();
        const destroy = fixture.debugElement.injector.get(DestroyRef);
        drafts.send(id, 'hello', destroy, notify);
        drafts.send(id, 'hello', destroy, notify);
        expect(facade.createComment).toHaveBeenCalledOnce();
        owner.set('new-user');
        drafts.update(id, 'another draft');
        result.error(new Error('late failure'));
        expect(drafts.get(id)).toMatchObject({ text: 'another draft', failed: false });
        expect(notify).not.toHaveBeenCalled();
    });
});
