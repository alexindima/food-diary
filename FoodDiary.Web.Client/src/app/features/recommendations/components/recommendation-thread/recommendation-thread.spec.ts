import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../../testing/async-testing';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { RecommendationComment } from '../../../../shared/models/dietologist.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { RecommendationsFacade } from '../../lib/recommendations.facade';
import { RecommendationThreadComponent } from './recommendation-thread';

let facade: {
    getComments: ReturnType<typeof vi.fn>;
    createComment: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
    facade = {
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
            button => button.textContent.trim() === 'RECOMMENDATIONS.DISCUSSION.SEND',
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
        const send = [...host.querySelectorAll('button')].find(button => button.textContent.trim() === 'RECOMMENDATIONS.DISCUSSION.SEND');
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
