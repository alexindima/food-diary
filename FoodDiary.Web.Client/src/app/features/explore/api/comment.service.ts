import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { replayableCreate } from 'fd-api/replayable-create';
import { catchError, map, type Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { RecipesSdk } from '../../../shared/api/sdk/generated/api/recipes.service';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { sdkPage } from '../../../shared/api/sdk/sdk-response';
import { rethrowApiError } from '../../../shared/lib/api-error.utils';
import type { PageOf } from '../../../shared/models/page-of.data';
import type { RecipeCommentId, RecipeId } from '../../../shared/models/semantics/entity-id';
import type { CreateCommentDto, RecipeComment, UpdateCommentDto } from '../models/comment.data';
import { commentFromSdk } from './community-sdk.mapper';

@Service()
export class CommentService {
    private readonly http = inject(HttpClient);

    protected readonly baseUrl = environment.apiUrls.recipes;
    private readonly sdk = createSdkConnection(RecipesSdk, this.baseUrl, this.http);

    public getComments(
        recipeId: RecipeId,
        page: number,
        limit: number,
        pinnedCommentId?: RecipeCommentId,
    ): Observable<PageOf<RecipeComment>> {
        const request = { version: this.sdk.version, recipeId, page, limit, pinnedCommentId };
        return this.sdk.client.getRecipesByRecipeIdComments(request).pipe(
            map(value => sdkPage(value, commentFromSdk)),
            catchError((error: unknown) => rethrowApiError('Get comments error', error)),
        );
    }

    public createComment(recipeId: RecipeId, dto: CreateCommentDto): Observable<RecipeComment> {
        return replayableCreate(idempotencyKey =>
            this.sdk.client.postRecipesByRecipeIdComments({
                version: this.sdk.version,
                recipeId,
                idempotencyKey,
                createRecipeCommentHttpRequest: dto,
            }),
        ).pipe(
            map(commentFromSdk),
            catchError((error: unknown) => rethrowApiError('Create comment error', error)),
        );
    }

    public updateComment(recipeId: RecipeId, commentId: RecipeCommentId, dto: UpdateCommentDto): Observable<RecipeComment> {
        return this.sdk.client
            .patchRecipesByRecipeIdCommentsByCommentId({
                version: this.sdk.version,
                recipeId,
                commentId,
                updateRecipeCommentHttpRequest: dto,
            })
            .pipe(
                map(commentFromSdk),
                catchError((error: unknown) => rethrowApiError('Update comment error', error)),
            );
    }

    public deleteComment(recipeId: RecipeId, commentId: RecipeCommentId): Observable<void> {
        return this.sdk.client
            .deleteRecipesByRecipeIdCommentsByCommentId({ version: this.sdk.version, recipeId, commentId })
            .pipe(catchError((error: unknown) => rethrowApiError('Delete comment error', error)));
    }
}
