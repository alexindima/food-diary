import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { environment } from '../../../../environments/environment';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { ExploreInteractionsFacade } from './explore-interactions.facade';

const recipeId = entityId<'recipe'>('lemon-soup');
const commentId = entityId<'recipe-comment'>('comment-1');
const recipeUrl = `${environment.apiUrls.recipes}/${recipeId}`;
const page = 2;
const limit = 10;
const emptyPage = { data: [], page, limit, totalItems: 0, totalPages: 0 };
const timestamp = '2026-11-20T09:00:00Z';
const comment = {
    id: commentId,
    recipeId,
    authorId: 'author-1',
    text: 'Good soup',
    createdAtUtc: timestamp,
    isOwnedByCurrentUser: true,
};
let facade: ExploreInteractionsFacade;
let http: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    facade = TestBed.inject(ExploreInteractionsFacade);
    http = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    http.verify();
});

it('keeps the selected filters when exploring a later page', async () => {
    const result = firstValueFrom(facade.queryRecipes(page, limit, { search: ' lemon ', category: 'soup' }));
    const request = http.expectOne(candidate => candidate.method === 'GET' && candidate.url === `${environment.apiUrls.recipes}/explore`);
    expect(request.request.params.get('search')).toBe('lemon');
    expect(request.request.params.get('category')).toBe('soup');
    expect(request.request.params.get('page')).toBe(String(page));
    request.flush(emptyPage);
    await expect(result).resolves.toEqual(emptyPage);
});

it('reads the current reaction and applies the requested replacement state', async () => {
    const status = firstValueFrom(facade.getLikeStatus(recipeId));
    http.expectOne({ method: 'GET', url: `${recipeUrl}/likes` }).flush({ isLiked: false, totalLikes: 0 });
    await expect(status).resolves.toEqual({ isLiked: false, totalLikes: 0 });

    const toggled = firstValueFrom(facade.toggleLike(recipeId, true));
    const request = http.expectOne({ method: 'POST', url: `${recipeUrl}/likes/toggle` });
    expect(request.request.body).toEqual({ isLiked: true });
    request.flush({ isLiked: true, totalLikes: 1 });
    await expect(toggled).resolves.toEqual({ isLiked: true, totalLikes: 1 });
});

it('requests the same pinned comment on a later page', async () => {
    const reading = firstValueFrom(facade.getComments(recipeId, page, limit, commentId));
    const request = http.expectOne(candidate => candidate.method === 'GET' && candidate.url === `${recipeUrl}/comments`);
    expect(request.request.params.get('pinnedCommentId')).toBe(commentId);
    expect(request.request.params.get('page')).toBe(String(page));
    request.flush(emptyPage);
    await expect(reading).resolves.toEqual(emptyPage);
});

it('keeps comment reads and mutations scoped to the same recipe and comment', async () => {
    const url = `${recipeUrl}/comments`;
    const reading = firstValueFrom(facade.getComments(recipeId, page, limit));
    http.expectOne({ method: 'GET', url: `${url}?page=${String(page)}&limit=${String(limit)}` }).flush(emptyPage);
    await expect(reading).resolves.toEqual(emptyPage);

    const creating = firstValueFrom(facade.createComment(recipeId, { text: comment.text }));
    const create = http.expectOne({ method: 'POST', url });
    expect(create.request.body).toEqual({ text: comment.text });
    create.flush(comment);
    await expect(creating).resolves.toMatchObject(comment);

    const editing = firstValueFrom(facade.updateComment(recipeId, commentId, { text: 'Excellent soup' }));
    const update = http.expectOne({ method: 'PATCH', url: `${url}/${commentId}` });
    expect(update.request.body).toEqual({ text: 'Excellent soup' });
    update.flush({ ...comment, text: 'Excellent soup' });
    await expect(editing).resolves.toMatchObject({ id: commentId, recipeId, text: 'Excellent soup' });

    const deleting = firstValueFrom(facade.deleteComment(recipeId, commentId));
    http.expectOne({ method: 'DELETE', url: `${url}/${commentId}` }).flush(null, {
        status: HttpStatusCode.NoContent,
        statusText: 'No Content',
    });
    await expect(deleting).resolves.toBeNull();
});

it('preserves a reported comment as the target of the filed report', async () => {
    const target = { kind: 'comment', commentId } as const;
    const filing = firstValueFrom(facade.createReport({ target, reason: 'Spam' }));
    const request = http.expectOne({ method: 'POST', url: environment.apiUrls.reports });
    expect(request.request.body).toMatchObject({ targetType: 'Comment', targetId: commentId, reason: 'Spam' });
    request.flush({
        id: 'report-1',
        reporterId: 'user-1',
        targetType: 'Comment',
        targetId: commentId,
        reason: 'Spam',
        status: 'Pending',
        createdAtUtc: timestamp,
    });
    await expect(filing).resolves.toMatchObject({ id: 'report-1', target, status: 'Pending' });
});
