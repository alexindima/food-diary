import { inject, Service } from '@angular/core';
import type { Observable } from 'rxjs';

import type {
    AttentionSignal,
    AttentionSignalSettings,
    BulkRecommendationResult,
    ClientSummary,
    ClientTask,
    CreateClientTaskRequest,
    CreateRecommendationRequest,
    DietologistClientGoals,
    DietologistInvitationForCurrentUser,
    DietologistPermissions,
    DietologistRecommendation,
    DietologistRelationship,
    InviteDietologistRequest,
    RecommendationTemplate,
    RecommendationTemplateRequest,
} from '../../../shared/models/dietologist.data';
import type { ClientTaskId, DietologistInvitationId, RecommendationTemplateId, UserId } from '../../../shared/models/semantics/entity-id';
import { type DietologistClientDashboardQuery, DietologistService } from '../api/dietologist.service';
import type { DietologistDashboardSnapshot } from './dietologist-dashboard.data';

@Service()
export class DietologistFacade {
    private readonly dietologistService = inject(DietologistService);

    public getRelationship(): Observable<DietologistRelationship | null> {
        return this.dietologistService.getRelationship();
    }

    public getInvitationForCurrentUser(invitationId: DietologistInvitationId): Observable<DietologistInvitationForCurrentUser> {
        return this.dietologistService.getInvitationForCurrentUser(invitationId);
    }

    public getClientProfile(clientUserId: UserId): Observable<ClientSummary> {
        return this.dietologistService.getClientProfile(clientUserId);
    }

    public getMyClients(): Observable<ClientSummary[]> {
        return this.dietologistService.getMyClients();
    }

    public getAttentionSignals(settings: AttentionSignalSettings): Observable<AttentionSignal[]> {
        return this.dietologistService.getAttentionSignals(settings);
    }

    public setAttentionSignalState(
        signal: AttentionSignal,
        action: 'Acknowledge' | 'Snooze',
        snoozedUntilUtc: string | null = null,
    ): Observable<void> {
        return this.dietologistService.setAttentionSignalState(signal, action, snoozedUntilUtc);
    }

    public getClientDashboard(clientUserId: UserId, query: DietologistClientDashboardQuery): Observable<DietologistDashboardSnapshot> {
        return this.dietologistService.getClientDashboard(clientUserId, query);
    }

    public getClientGoals(clientUserId: UserId): Observable<DietologistClientGoals> {
        return this.dietologistService.getClientGoals(clientUserId);
    }

    public getRecommendationsForClient(clientUserId: UserId, page = 1, recommendationId?: string): Observable<DietologistRecommendation[]> {
        return this.dietologistService.getRecommendationsForClient(clientUserId, page, recommendationId);
    }

    public disconnectClient(clientUserId: UserId, expectedInvitationId: DietologistInvitationId): Observable<void> {
        return this.dietologistService.disconnectClient(clientUserId, expectedInvitationId);
    }

    public createRecommendation(clientUserId: UserId, request: CreateRecommendationRequest): Observable<DietologistRecommendation> {
        return this.dietologistService.createRecommendation(clientUserId, request);
    }

    public getTasksForClient(clientUserId: UserId, page = 1, recommendationId?: string, taskId?: ClientTaskId): Observable<ClientTask[]> {
        if (taskId !== undefined) {
            return this.dietologistService.getTasksForClient(clientUserId, page, recommendationId, taskId);
        }
        return recommendationId === undefined
            ? this.dietologistService.getTasksForClient(clientUserId, page)
            : this.dietologistService.getTasksForClient(clientUserId, page, recommendationId);
    }

    public createTask(clientUserId: UserId, request: CreateClientTaskRequest): Observable<ClientTask> {
        return this.dietologistService.createTask(clientUserId, request);
    }

    public cancelTask(taskId: ClientTaskId, expectedStatusChangedAtUtc: string | null = null): Observable<ClientTask> {
        return this.dietologistService.cancelTask(taskId, expectedStatusChangedAtUtc);
    }

    public searchRecommendationTemplates(search = '', includeArchived = false): Observable<RecommendationTemplate[]> {
        return this.dietologistService.searchRecommendationTemplates(search, includeArchived);
    }

    public createRecommendationTemplate(request: RecommendationTemplateRequest): Observable<RecommendationTemplate> {
        return this.dietologistService.createRecommendationTemplate(request);
    }

    public archiveRecommendationTemplate(templateId: RecommendationTemplateId): Observable<void> {
        return this.dietologistService.archiveRecommendationTemplate(templateId);
    }

    public bulkCreateRecommendations(
        clientUserIds: UserId[],
        text: string,
        idempotencyKey: string,
        expectedInvitationIds?: DietologistInvitationId[],
    ): Observable<BulkRecommendationResult> {
        return this.dietologistService.bulkCreateRecommendations(clientUserIds, text, idempotencyKey, expectedInvitationIds);
    }

    public invite(request: InviteDietologistRequest): Observable<void> {
        return this.dietologistService.invite(request);
    }

    public acceptInvitationForCurrentUser(invitationId: DietologistInvitationId): Observable<void> {
        return this.dietologistService.acceptInvitationForCurrentUser(invitationId);
    }

    public declineInvitationForCurrentUser(invitationId: DietologistInvitationId): Observable<void> {
        return this.dietologistService.declineInvitationForCurrentUser(invitationId);
    }

    public updatePermissions(
        expectedInvitationId: DietologistInvitationId,
        expectedPermissions: DietologistPermissions,
        permissions: DietologistPermissions,
    ): Observable<void> {
        return this.dietologistService.updatePermissions(expectedInvitationId, expectedPermissions, permissions);
    }

    public revokeRelationship(expectedInvitationId: DietologistInvitationId): Observable<void> {
        return this.dietologistService.revokeRelationship(expectedInvitationId);
    }
}

export { CLIENT_SECTION_PAGE_SIZE } from '../api/dietologist.service';
