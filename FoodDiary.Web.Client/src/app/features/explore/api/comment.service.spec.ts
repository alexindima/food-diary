import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { environment } from '../../../../environments/environment';
import type { ApiErrorHttpResponse } from '../../../shared/api/sdk/generated/model/api-error-http-response';
import type { PageOf } from '../../../shared/models/page-of.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { RecipeComment } from '../models/comment.data';
import { CommentService } from './comment.service';

const BASE_URL = environment.apiUrls.recipes;
const PAGE = 1;
const LIMIT = 10;

let service: CommentService;
let httpMock: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [CommentService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(CommentService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('CommentService', () => {
    it('gets paged comments', async () => {
        const page = createPage();

        const pending = firstValueFrom(service.getComments(entityId<'recipe'>('recipe-1'), PAGE, LIMIT));

        const req = httpMock.expectOne(request => request.url === `${BASE_URL}/recipe-1/comments` && request.method === 'GET');
        expect(req.request.params.get('page')).toBe(String(PAGE));
        expect(req.request.params.get('limit')).toBe(String(LIMIT));
        req.flush(page);
        await expect(pending).resolves.toEqual(page);
    });

    it('propagates a load failure so the discussion can retry instead of claiming it is empty', async () => {
        const pending = firstValueFrom(service.getComments(entityId<'recipe'>('recipe-1'), PAGE, LIMIT));

        const req = httpMock.expectOne(`${BASE_URL}/recipe-1/comments?page=${PAGE}&limit=${LIMIT}`);
        req.flush('Server Error', { status: HttpStatusCode.InternalServerError, statusText: 'Server Error' });
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.InternalServerError });
    });

    it('creates, updates, and deletes comments', async () => {
        const comment = createComment();

        const created = firstValueFrom(service.createComment(entityId<'recipe'>('recipe-1'), { text: 'Created' }));
        const createReq = httpMock.expectOne(`${BASE_URL}/recipe-1/comments`);
        expect(createReq.request.method).toBe('POST');
        expect(createReq.request.body).toEqual({ text: 'Created' });
        createReq.flush(comment);
        await expect(created).resolves.toEqual(comment);

        const updated = firstValueFrom(
            service.updateComment(entityId<'recipe'>('recipe-1'), entityId<'recipe-comment'>('comment-1'), { text: 'Updated' }),
        );
        const updateReq = httpMock.expectOne(`${BASE_URL}/recipe-1/comments/comment-1`);
        expect(updateReq.request.method).toBe('PATCH');
        expect(updateReq.request.body).toEqual({ text: 'Updated' });
        updateReq.flush(comment);
        await expect(updated).resolves.toEqual(comment);

        const deleted = firstValueFrom(service.deleteComment(entityId<'recipe'>('recipe-1'), entityId<'recipe-comment'>('comment-1')));
        const deleteReq = httpMock.expectOne(`${BASE_URL}/recipe-1/comments/comment-1`);
        expect(deleteReq.request.method).toBe('DELETE');
        deleteReq.flush(null);
        await expect(deleted).resolves.toBeNull();
    });
});

function createPage(): PageOf<RecipeComment> {
    return {
        data: [createComment()],
        page: PAGE,
        limit: LIMIT,
        totalPages: 1,
        totalItems: 1,
    };
}

describe('Recipe comment write responses', () => {
    const recipeId = entityId<'recipe'>('a27d168c-a181-44e9-af4f-1abb9daa4d5d');
    const commentId = entityId<'recipe-comment'>('524059ff-3cd3-4495-9f33-f440d03d03fb');
    const collection = `${BASE_URL}/${recipeId}/comments`;
    const selection = `${collection}/${commentId}`;

    it('propagates the unavailable recipe when the comment is submitted after removal', async () => {
        const body = { text: 'Would this work with frozen vegetables?' };
        const pending = firstValueFrom(service.createComment(recipeId, body));
        const removed = { error: 'Recipe.NotFound' } satisfies ApiErrorHttpResponse;
        const request = httpMock.expectOne({ method: 'POST', url: collection });
        expect(request.request.headers.get('Idempotency-Key')).toBeTruthy();
        expect(request.request.body).toEqual(body);
        request.flush(removed, { status: HttpStatusCode.NotFound, statusText: 'Not Found' });

        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.NotFound, error: removed });
    });

    it('preserves the comment author restriction and the attempted edit', async () => {
        const body = { text: 'Update from another tab' };
        const pending = firstValueFrom(service.updateComment(recipeId, commentId, body));
        const forbidden = { error: 'RecipeComment.NotAuthor' } satisfies ApiErrorHttpResponse;
        const request = httpMock.expectOne({ method: 'PATCH', url: selection });
        expect(request.request.body).toEqual(body);
        request.flush(forbidden, { status: HttpStatusCode.Forbidden, statusText: 'Forbidden' });

        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.Forbidden, error: forbidden });
    });

    it('returns the missing comment result to a caller deleting a stale comment', async () => {
        const pending = firstValueFrom(service.deleteComment(recipeId, commentId));
        const removed = { error: 'RecipeComment.NotFound' } satisfies ApiErrorHttpResponse;
        const request = httpMock.expectOne({ method: 'DELETE', url: selection });
        expect(request.request.body).toBeNull();
        request.flush(removed, { status: HttpStatusCode.NotFound, statusText: 'Not Found' });

        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.NotFound, error: removed });
    });
});

function createComment(): RecipeComment {
    return {
        id: entityId<'recipe-comment'>('comment-1'),
        recipeId: entityId<'recipe'>('recipe-1'),
        authorId: entityId<'user'>('user-1'),
        authorFirstName: null,
        text: 'Nice',
        createdAtUtc: utcInstant('2026-05-16T10:00:00.000Z'),
        modifiedAtUtc: null,
        isOwnedByCurrentUser: true,
    };
}
