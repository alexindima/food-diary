using FoodDiary.Modules.Dietologist.Application.Commands.AcceptInvitation;
using FoodDiary.Modules.Dietologist.Application.Commands.AcceptInvitationForCurrentUser;
using FoodDiary.Modules.Dietologist.Application.Commands.CancelClientTask;
using FoodDiary.Modules.Dietologist.Application.RecommendationTemplates.Commands.ArchiveRecommendationTemplate;
using FoodDiary.Modules.Dietologist.Application.Commands.BulkCreateRecommendations;
using FoodDiary.Modules.Dietologist.Application.Commands.ChangeClientTaskStatus;
using FoodDiary.Modules.Dietologist.Application.Commands.CreateClientTask;
using FoodDiary.Modules.Dietologist.Application.RecommendationTemplates.Commands.CreateRecommendationTemplate;
using FoodDiary.Modules.Dietologist.Application.Commands.CreateRecommendation;
using FoodDiary.Modules.Dietologist.Application.Commands.CreateRecommendationComment;
using FoodDiary.Modules.Dietologist.Application.Commands.DeclineInvitation;
using FoodDiary.Modules.Dietologist.Application.Commands.DeclineInvitationForCurrentUser;
using FoodDiary.Modules.Dietologist.Application.Commands.DisconnectDietologist;
using FoodDiary.Modules.Dietologist.Application.Commands.InviteDietologist;
using FoodDiary.Modules.Dietologist.Application.Commands.MarkRecommendationRead;
using FoodDiary.Modules.Dietologist.Application.Commands.RevokeInvitation;
using FoodDiary.Modules.Dietologist.Application.Commands.UpdateDietologistPermissions;
using FoodDiary.Modules.Dietologist.Application.RecommendationTemplates.Commands.UpdateRecommendationTemplate;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyRecommendations;
using FoodDiary.Modules.Dietologist.Application.Queries.GetRecommendationComments;
using FoodDiary.Modules.Dietologist.Application.Queries.GetRecommendationsForClient;
using FoodDiary.Modules.Dashboard.Contracts.Queries.GetDietologistClientDashboard;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Queries.GetAttentionSignals;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Commands.SetAttentionSignalState;
using FoodDiary.Modules.Dietologist.Application.Queries.GetClientGoals;
using FoodDiary.Modules.Dietologist.Application.Queries.GetClientProfile;
using FoodDiary.Modules.Dietologist.Application.Queries.GetInvitationByToken;
using FoodDiary.Modules.Dietologist.Application.Queries.GetInvitationForCurrentUser;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyClients;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyClientTaskPlan;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyClientTasks;
using FoodDiary.Modules.Dietologist.Application.Queries.GetClientTasksForDietologist;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyDietologist;
using FoodDiary.Modules.Dietologist.Application.Queries.GetMyDietologistRelationship;
using FoodDiary.Modules.Dietologist.Application.RecommendationTemplates.Queries.SearchRecommendationTemplates;
using FoodDiary.Modules.Dietologist.Presentation.Requests;

namespace FoodDiary.Modules.Dietologist.Presentation.Mappings;

public static class DietologistHttpMappings {
    extension(GetAttentionSignalsHttpQuery query) {
        public GetAttentionSignalsQuery ToQuery(Guid userId) =>
                new(
                    userId,
                    query.InactivityDays,
                    query.CalorieDeviationPercent,
                    query.SustainedDays,
                    query.WeightChangePercent,
                    query.LookbackDays);
    }

    extension(SetAttentionSignalStateHttpRequest request) {
        public SetAttentionSignalStateCommand ToCommand(
                Guid userId,
                string signalId) =>
                new(userId, request.ClientUserId, signalId, request.Action, request.SnoozedUntilUtc);
    }

    extension(InviteDietologistHttpRequest request) {
        public InviteDietologistCommand ToCommand(Guid userId) =>
                new(userId, request.DietologistEmail, request.Permissions.ToInput());
    }

    extension(AcceptInvitationHttpRequest request) {
        public AcceptInvitationCommand ToCommand(Guid userId) =>
                new(request.InvitationId, request.Token, userId);
    }

    extension(Guid invitationId) {
        public AcceptInvitationForCurrentUserCommand ToCurrentUserAcceptCommand(Guid userId) =>
                new(userId, invitationId);

        public DeclineInvitationForCurrentUserCommand ToCurrentUserDeclineCommand(Guid userId) =>
                new(userId, invitationId);

        public GetInvitationByTokenQuery ToInvitationQuery(Guid userId) => new(userId, invitationId);

        public GetInvitationForCurrentUserQuery ToCurrentUserInvitationQuery(Guid userId) =>
                new(userId, invitationId);
    }

    extension(DeclineInvitationHttpRequest request) {
        public DeclineInvitationCommand ToCommand(Guid userId) =>
                new(request.InvitationId, request.Token, userId);
    }

    extension(UpdateDietologistPermissionsHttpRequest request) {
        public UpdateDietologistPermissionsCommand ToCommand(Guid userId, Guid expectedInvitationId) =>
                new(userId, request.Permissions.ToInput(), expectedInvitationId, request.ExpectedPermissions.ToInput());
    }

    extension(Guid userId) {
        public RevokeInvitationCommand ToRevokeInvitationCommand(Guid expectedInvitationId) => new(userId, expectedInvitationId);

        public GetMyDietologistQuery ToMyDietologistQuery() => new(userId);

        public GetMyDietologistRelationshipQuery ToMyDietologistRelationshipQuery() => new(userId);

        public GetMyClientsQuery ToMyClientsQuery(int page = 1, int limit = 50) => new(userId, page, limit);

        public GetMyClientTaskPlanQuery ToMyClientTaskPlanQuery(DateTimeOffset fromUtc, DateTimeOffset toUtc, int limit) =>
            new(userId, fromUtc.UtcDateTime, toUtc.UtcDateTime, limit);

        public GetMyClientTasksQuery ToMyClientTasksQuery(GetMyClientTasksHttpQuery? query = null) =>
            new(userId, query?.Page ?? 1, query?.Limit ?? 20, query is null ? null : new(
                query.TaskId, query.RecommendationId, query.Archived, query.FromUtc?.UtcDateTime,
                query.ToUtc?.UtcDateTime, query.UndatedOnly, query.OpenOnly, query.DiaryDate));

        public SearchRecommendationTemplatesQuery ToSearchTemplatesQuery(
                string? search,
                bool includeArchived,
                int page = 1,
                int limit = 50) =>
                new(userId, search, includeArchived, page, limit);

        public GetMyRecommendationsQuery ToMyRecommendationsQuery(
                int page = 1, int limit = 50, Guid? recommendationId = null, bool? archived = null, bool unreadOnly = false) =>
                new(userId, page, limit, recommendationId, archived, unreadOnly);
    }

    extension(DisconnectClientHttpRequest request) {
        public DisconnectDietologistCommand ToCommand(Guid userId, Guid expectedInvitationId) =>
                new(userId, request.ClientUserId, expectedInvitationId);
    }

    extension(GetClientDashboardHttpQuery query) {
        public GetDietologistClientDashboardQuery ToClientDashboardQuery(
        Guid userId, Guid clientUserId, DateTime todayUtc) {
            DateTime dateFrom = query.DateFrom ?? query.Date ?? todayUtc.Date;
            DateTime? dateTo = query.DateTo ?? query.Date;

            return new(userId, clientUserId, dateFrom, dateTo, query.Page, query.Limit, query.Locale, query.TrendDays, query.ComparePrevious);
        }
    }

    extension(Guid clientUserId) {
        public GetClientProfileQuery ToClientProfileQuery(Guid userId) =>
                new(userId, clientUserId);

        public GetClientGoalsQuery ToClientGoalsQuery(Guid userId) =>
                new(userId, clientUserId);

        public GetClientTasksForDietologistQuery ToClientTasksQuery(
            Guid userId, int page = 1, int limit = 50, Guid? recommendationId = null, Guid? taskId = null) =>
                new(userId, clientUserId, page, limit, recommendationId, taskId);

        public GetRecommendationsForClientQuery ToRecommendationsForClientQuery(
        Guid userId, int page = 1, int limit = 50, Guid? recommendationId = null) =>
                new(userId, clientUserId, page, limit, recommendationId);
    }

    extension(CreateRecommendationHttpRequest request) {
        public CreateRecommendationCommand ToCommand(
        Guid userId, Guid clientUserId) =>
                new(userId, clientUserId, request.Text, request.MealId);
    }

    extension(CreateClientTaskHttpRequest request) {
        public CreateClientTaskCommand ToCommand(
                Guid userId,
                Guid clientUserId) =>
                new(userId, clientUserId, request.Title, request.Details, request.DueAtUtc, request.RecommendationId,
                    request.DueDate, request.MealType, request.RequiresPhoto);
    }

    extension(ChangeClientTaskStatusHttpRequest request) {
        public ChangeClientTaskStatusCommand ToCommand(
                Guid userId,
                Guid taskId) =>
                new(userId, taskId, request.Status, request.MealId, request.ExpectedStatusChangedAtUtc);
    }

    extension(Guid taskId) {
        public CancelClientTaskCommand ToCancelClientTaskCommand(Guid userId, DateTime? expectedStatusChangedAtUtc = null) =>
                new(userId, taskId, expectedStatusChangedAtUtc);
    }

    extension(RecommendationTemplateHttpRequest request) {
        public CreateRecommendationTemplateCommand ToCreateTemplateCommand(
                Guid userId) =>
                new(userId, request.Name, request.Text);

        public UpdateRecommendationTemplateCommand ToUpdateTemplateCommand(
                Guid templateId,
                Guid userId) =>
                new(userId, templateId, request.Name, request.Text);
    }

    extension(Guid templateId) {
        public ArchiveRecommendationTemplateCommand ToArchiveTemplateCommand(Guid userId) =>
                new(userId, templateId);
    }

    extension(BulkCreateRecommendationsHttpRequest request) {
        public BulkCreateRecommendationsCommand ToCommand(
                Guid userId) =>
                new(userId, request.ClientUserIds, request.Text, request.IdempotencyKey, request.ExpectedInvitationIds);
    }

    extension(CreateRecommendationCommentHttpRequest request) {
        public CreateRecommendationCommentCommand ToCommand(
                Guid userId,
                Guid recommendationId) =>
                new(userId, recommendationId, request.Text);
    }

    extension(Guid recommendationId) {
        public GetRecommendationCommentsQuery ToRecommendationCommentsQuery(
                Guid userId, int page, int limit, bool newestFirst = false) =>
                new(userId, recommendationId, page, limit, newestFirst);

        public MarkRecommendationReadCommand ToMarkReadCommand(Guid userId, Guid? lastCommentId = null) =>
                new(userId, recommendationId, lastCommentId);
    }

    extension(DietologistPermissionsHttpRequest request) {
        private DietologistPermissionsInput ToInput() =>
                new(request.ShareMeals, request.ShareStatistics, request.ShareWeight,
                    request.ShareWaist, request.ShareGoals, request.ShareHydration, request.ShareProfile, request.ShareFasting);
    }
}
