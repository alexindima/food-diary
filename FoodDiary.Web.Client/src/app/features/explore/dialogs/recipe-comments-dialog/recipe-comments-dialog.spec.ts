import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { ExploreInteractionsFacade } from '../../lib/explore-interactions.facade';
import type { RecipeComment } from '../../models/comment.data';
import { RecipeCommentsDialogComponent } from './recipe-comments-dialog';

const recipeId = entityId<'recipe'>('soup');
const comment: RecipeComment = {
    id: entityId<'recipe-comment'>('first'),
    recipeId,
    authorId: entityId<'user'>('user'),
    authorFirstName: 'Ann',
    createdAtUtc: utcInstant('2026-04-12T10:00:00Z'),
    text: 'Hello',
    isOwnedByCurrentUser: false,
};
const firstPage = { data: [comment], page: 1, limit: 20, totalPages: 2, totalItems: 21 };
const getComments = vi.fn<ExploreInteractionsFacade['getComments']>();
const createComment = vi.fn<ExploreInteractionsFacade['createComment']>();
beforeEach(() => {
    getComments.mockReset().mockReturnValue(of(firstPage));
    createComment.mockReset();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: { recipeId } },
            { provide: FdUiDialogRef, useValue: { close: vi.fn() } },
            { provide: FdUiToastService, useValue: { error: vi.fn() } },
            { provide: ExploreInteractionsFacade, useValue: { getComments, createComment } },
        ],
    });
});

it('distinguishes a failed load from an empty discussion and retries the same page', () => {
    getComments.mockReturnValueOnce(throwError(() => new Error('offline')));
    const fixture = TestBed.createComponent(RecipeCommentsDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('COMMENTS.RETRY');
    expect(host.textContent).not.toContain('COMMENTS.NO_COMMENTS');
    fixture.componentInstance['loadNext']();
    fixture.detectChanges();
    expect(getComments).toHaveBeenLastCalledWith(recipeId, 1, firstPage.limit, undefined);
    expect(host.textContent).toContain('Ann');
    expect(host.textContent).toContain('Hello');
});

it('highlights a notification target once and preserves its position through replies and paging', () => {
    TestBed.overrideProvider(FD_UI_DIALOG_DATA, { useValue: { recipeId, pinnedCommentId: comment.id } });
    const fixture = TestBed.createComponent(RecipeCommentsDialogComponent);
    const component = fixture.componentInstance;
    const host = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    expect(getComments).toHaveBeenCalledExactlyOnceWith(recipeId, 1, firstPage.limit, comment.id);
    expect(host.querySelector('article.is-pinned')?.textContent).toContain('COMMENTS.PINNED');
    createComment.mockReturnValueOnce(of({ ...comment, id: entityId<'recipe-comment'>('reply'), text: 'Thanks!' }));
    component['draft'].set({ text: 'Thanks!' });
    component['submit']();
    getComments.mockReturnValueOnce(
        of({ ...firstPage, page: 2, data: [comment, { ...comment, id: entityId<'recipe-comment'>('older') }] }),
    );
    component['loadNext']();
    fixture.detectChanges();
    expect(getComments).toHaveBeenLastCalledWith(recipeId, 2, firstPage.limit, comment.id);
    expect(host.querySelectorAll('article.is-pinned')).toHaveLength(1);
    expect(component['comments']().map(item => item.id)).toEqual(['first', 'reply', 'older']);
});

it('explains an unavailable target after a successful read without marking another comment', () => {
    const missing = entityId<'recipe-comment'>('removed');
    TestBed.overrideProvider(FD_UI_DIALOG_DATA, { useValue: { recipeId, pinnedCommentId: missing } });
    getComments.mockReturnValueOnce(throwError(() => new Error('offline')));
    const fixture = TestBed.createComponent(RecipeCommentsDialogComponent);
    const host = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    expect(host.querySelector('[role=status]:not([hidden])')?.textContent).toContain('PUBLIC_RECIPES.ACTION_ERROR');
    fixture.componentInstance['loadNext']();
    fixture.detectChanges();
    expect(getComments).toHaveBeenLastCalledWith(recipeId, 1, firstPage.limit, missing);
    expect(host.querySelector('[role=status]:not([hidden])')?.textContent).toContain('COMMENTS.MISSING');
    expect(host.querySelector('article')?.textContent).toContain('Hello');
    expect(host.querySelector('article.is-pinned')).toBeNull();
});

it('blocks paging while sending a comment and keeps the draft on failure', () => {
    const pending = new Subject<RecipeComment>();
    createComment.mockReturnValue(pending);
    const fixture = TestBed.createComponent(RecipeCommentsDialogComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component['draft'].set({ text: 'Retry this' });
    component['submit']();
    component['loadNext']();
    expect(getComments).toHaveBeenCalledOnce();
    const error = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
    pending.error(new Error('offline'));
    expect(error).toHaveBeenCalledWith('PUBLIC_RECIPES.ACTION_ERROR');
    expect(component['draft']().text).toBe('Retry this');
    expect(component['submitting']()).toBe(false);
});

it('submits one trimmed reply and keeps comments unique when the next page overlaps', () => {
    const pending = new Subject<RecipeComment>();
    createComment.mockReturnValue(pending);
    const fixture = TestBed.createComponent(RecipeCommentsDialogComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    component['draft'].set({ text: '  Thanks! ' });
    component['submit']();
    component['submit']();
    expect(createComment).toHaveBeenCalledExactlyOnceWith(recipeId, { text: 'Thanks!' });
    pending.next({ ...comment, id: entityId<'recipe-comment'>('reply'), isOwnedByCurrentUser: true, text: 'Thanks!' });
    pending.complete();
    getComments.mockReturnValueOnce(
        of({ ...firstPage, page: 2, data: [comment, { ...comment, id: entityId<'recipe-comment'>('older') }] }),
    );
    component['loadNext']();
    expect(component['draft']().text).toBe('');
    expect(component['comments']().map(item => item.id)).toEqual(['reply', 'first', 'older']);
    expect(component['showLoadButton']()).toBe(false);
});
