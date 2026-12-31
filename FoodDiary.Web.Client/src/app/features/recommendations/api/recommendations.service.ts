import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { replayableCreate } from 'fd-api/replayable-create';
import { EMPTY, expand, map, type Observable, reduce } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { loadPagedCollection } from '../../../shared/api/load-paged-collection';
import { RecommendationsSdk } from '../../../shared/api/sdk/generated/api/recommendations.service';
import { recommendationCommentFromSdk, recommendationFromSdk } from '../../../shared/api/sdk/recommendation-sdk.mapper';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { sdkPage } from '../../../shared/api/sdk/sdk-response';
import type {
    CreateRecommendationCommentRequest,
    DietologistRecommendation,
    RecommendationComment,
} from '../../../shared/models/dietologist.data';
import type { PageOf } from '../../../shared/models/page-of.data';
import type { RecommendationCommentId, RecommendationId } from '../../../shared/models/semantics/entity-id';
import { PLAN_PAGE_SIZE } from '../lib/recommendation-page-size';

@Service()
export class RecommendationsService {
    private readonly http = inject(HttpClient);

    protected readonly baseUrl = environment.apiUrls.recommendations;
    private readonly sdk = createSdkConnection(RecommendationsSdk, this.baseUrl, this.http);

    public getMyRecommendations(): Observable<DietologistRecommendation[]> {
        return loadPagedCollection((page, limit) =>
            this.sdk.client
                .getRecommendations({ version: this.sdk.version, page, limit })
                .pipe(map(values => values.map(recommendationFromSdk))),
        );
    }

    public getPage(
        page: number,
        filter: { archived?: boolean; recommendationId?: RecommendationId; unreadOnly?: boolean },
        limit = PLAN_PAGE_SIZE,
    ): Observable<DietologistRecommendation[]> {
        return this.sdk.client
            .getRecommendations({ version: this.sdk.version, page, limit, ...filter })
            .pipe(map(values => values.map(recommendationFromSdk)));
    }

    public markAsRead(recommendationId: RecommendationId, lastCommentId?: RecommendationCommentId): Observable<void> {
        return this.sdk.client.putRecommendationsByRecommendationIdRead({ version: this.sdk.version, recommendationId, lastCommentId });
    }

    public getComments(recommendationId: RecommendationId): Observable<RecommendationComment[]> {
        return this.readCommentPage(recommendationId, 1).pipe(
            expand(response => (response.page < response.totalPages ? this.readCommentPage(recommendationId, response.page + 1) : EMPTY)),
            reduce((comments, response) => [...comments, ...response.data], [] as RecommendationComment[]),
        );
    }

    public createComment(
        recommendationId: RecommendationId,
        request: CreateRecommendationCommentRequest,
    ): Observable<RecommendationComment> {
        return replayableCreate(idempotencyKey =>
            this.sdk.client.postRecommendationsByRecommendationIdComments({
                version: this.sdk.version,
                recommendationId,
                idempotencyKey,
                createRecommendationCommentHttpRequest: request,
            }),
        ).pipe(map(recommendationCommentFromSdk));
    }

    public getCommentPage(recommendationId: RecommendationId, page: number): Observable<PageOf<RecommendationComment>> {
        return this.sdk.client
            .getRecommendationsByRecommendationIdComments({
                version: this.sdk.version,
                recommendationId,
                page,
                limit: 20,
                newestFirst: true,
            })
            .pipe(map(value => sdkPage(value, recommendationCommentFromSdk)));
    }

    private readCommentPage(recommendationId: RecommendationId, page: number): Observable<PageOf<RecommendationComment>> {
        return this.sdk.client
            .getRecommendationsByRecommendationIdComments({ version: this.sdk.version, recommendationId, page, limit: 50 })
            .pipe(map(value => sdkPage(value, recommendationCommentFromSdk)));
    }
}
