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
    expect(getComments).toHaveBeenLastCalledWith(recipeId, 1, firstPage.limit);
    expect(host.textContent).toContain('Ann');
    expect(host.textContent).toContain('Hello');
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
