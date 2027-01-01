import { inject, Service } from '@angular/core';
import type { Observable } from 'rxjs';

import type {
    ClientTask,
    ClientTaskStatus,
    CreateRecommendationCommentRequest,
    DietologistRecommendation,
    RecommendationComment,
} from '../../../shared/models/dietologist.data';
import type { PageOf } from '../../../shared/models/page-of.data';
import type { UtcInstant } from '../../../shared/models/semantics/date-value';
import type { ClientTaskId, RecommendationCommentId, RecommendationId } from '../../../shared/models/semantics/entity-id';
import { type ClientTaskPlan, ClientTasksService, type TaskFilter, type TaskWeek } from '../api/client-tasks.service';
import { RecommendationsService } from '../api/recommendations.service';
import { PLAN_PAGE_SIZE } from './recommendation-page-size';

@Service()
export class RecommendationsFacade {
    private readonly recommendationsService = inject(RecommendationsService);
    private readonly clientTasksService = inject(ClientTasksService);

    public getMyRecommendations(): Observable<DietologistRecommendation[]> {
        return this.recommendationsService.getMyRecommendations();
    }

    public advicePage(
        page: number,
        filter: { archived?: boolean; recommendationId?: RecommendationId; unreadOnly?: boolean },
        limit = PLAN_PAGE_SIZE,
    ): Observable<DietologistRecommendation[]> {
        return this.recommendationsService.getPage(page, filter, limit);
    }

    public taskPage(page: number, filter: TaskFilter, limit = PLAN_PAGE_SIZE): Observable<ClientTask[]> {
        return this.clientTasksService.getPage(page, filter, limit);
    }

    public getCommentPage(id: RecommendationId, page: number): Observable<PageOf<RecommendationComment>> {
        return this.recommendationsService.getCommentPage(id, page);
    }

    public markAsRead(recommendationId: RecommendationId, lastCommentId?: RecommendationCommentId): Observable<void> {
        return this.recommendationsService.markAsRead(recommendationId, lastCommentId);
    }

    public getComments(recommendationId: RecommendationId): Observable<RecommendationComment[]> {
        return this.recommendationsService.getComments(recommendationId);
    }

    public createComment(
        recommendationId: RecommendationId,
        request: CreateRecommendationCommentRequest,
    ): Observable<RecommendationComment> {
        return this.recommendationsService.createComment(recommendationId, request);
    }

    public taskPlan(week: TaskWeek): Observable<ClientTaskPlan> {
        return this.clientTasksService.getPlan(week);
    }

    public getMyTasks(filter: TaskFilter = {}, firstPage?: ClientTask[]): Observable<ClientTask[]> {
        return this.clientTasksService.getMyTasks(filter, firstPage);
    }

    public changeTaskStatus(
        taskId: ClientTaskId,
        status: Extract<ClientTaskStatus, 'Open' | 'Completed'>,
        expectedStatusChangedAtUtc: UtcInstant | null,
    ): Observable<ClientTask> {
        return this.clientTasksService.changeStatus(taskId, status, { expectedStatusChangedAtUtc });
    }
}
