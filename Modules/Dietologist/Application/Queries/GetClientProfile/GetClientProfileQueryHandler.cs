using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Queries.GetAttentionSignals;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Application.Mappings;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Queries.GetClientProfile;

public sealed class GetClientProfileQueryHandler(
    IDietologistInvitationReadModelRepository invitations,
    ICurrentUserAccessService currentUserAccessService,
    AttentionSignalReader signals,
    TimeProvider timeProvider,
    IClientTaskReadModelRepository tasks,
    IRecommendationReadModelRepository recommendations,
    IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetClientProfileQuery, Result<ClientProfileModel>> {
    private const int TaskPreviewLimit = 3;
    private static readonly ReadSnapshotBudget OverviewBudget = new(TimeSpan.FromSeconds(5), MaximumQueries: 3);

    public async Task<Result<ClientProfileModel>> Handle(GetClientProfileQuery query, CancellationToken cancellationToken) {
        Result<UserId> actor = await CurrentUserAccessResolver.ResolveAsync(query.UserId, currentUserAccessService, cancellationToken);
        if (actor.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<ClientProfileModel>(actor);
        }
        Result<UserId> clientId = UserIdParser.Parse(query.ClientUserId,
            Errors.Validation.Invalid(nameof(query.ClientUserId), "Client user id must not be empty."));
        if (clientId.IsFailure) {
            return UserIdParser.ToFailure<ClientProfileModel>(clientId);
        }

        DietologistInvitationReadModel? invitation = await invitations.GetActiveByClientAndDietologistReadModelAsync(
            clientId.Value, actor.Value, cancellationToken);
        if (invitation is null) {
            return Result.Failure<ClientProfileModel>(DietologistErrors.AccessDenied);
        }

        DateTime nowUtc = timeProvider.GetUtcNow().UtcDateTime;
        var client = invitation.ToClientSummaryModel();
        DietologistPermissionsModel permissions = client.Permissions;
        IReadOnlyList<AttentionSignalModel> visible =
            permissions.ShareMeals || permissions.ShareWeight || (permissions.ShareStatistics && permissions.ShareGoals)
                ? await signals.ReadAsync(actor.Value, [client], new GetAttentionSignalsQuery(actor.Value.Value), nowUtc, cancellationToken)
                : [];

        // Recheck the original relationship after metrics. Counts, task preview and reply must agree.
        return await snapshots.ExecuteAsync(OverviewBudget,
            token => ReadOverviewAsync(actor.Value, invitation, client, visible, nowUtc, token), cancellationToken);
    }

    private async Task<Result<ClientProfileModel>> ReadOverviewAsync(
        UserId actor, DietologistInvitationReadModel invitation, ClientSummaryModel client, IReadOnlyList<AttentionSignalModel> visible,
        DateTime nowUtc, CancellationToken cancellationToken) {
        var clientId = new UserId(invitation.ClientUserId);
        ClientOverviewReadModel? overview = await invitations.GetActiveClientOverviewAsync(
            clientId, actor, cancellationToken);
        if (overview?.InvitationId != invitation.InvitationId) {
            return Result.Failure<ClientProfileModel>(DietologistErrors.AccessDenied);
        }
        if (overview.Permissions != invitation.Permissions) {
            return Result.Failure<ClientProfileModel>(DietologistErrors.PermissionDenied);
        }
        if (!LocalCalendar.TryResolve(overview.TimeZoneId, offsetMinutes: null, out TimeZoneInfo zone)) {
            return Result.Failure<ClientProfileModel>(Errors.Validation.Invalid(nameof(overview.TimeZoneId), "Unknown time zone."));
        }

        var invitationId = new DietologistInvitationId(overview.InvitationId);
        IReadOnlyList<ClientTaskReadModel> preview = await tasks.GetPreviewAsync(
            actor, clientId, invitationId, TaskPreviewLimit, cancellationToken);
        RecommendationReadModel? latest = await recommendations.GetLatestClientReplyAsync(
            actor, clientId, invitationId, cancellationToken);
        return Result.Success(new ClientProfileModel(
            client, client.Permissions.ShareProfile ? overview.TimeZoneId : null, LocalCalendar.DateAt(nowUtc, zone),
            visible, overview.OpenTaskCount, overview.CompletedTaskCount,
            [.. preview.Select(task => task.ToModel(nowUtc, forDietologist: true))], latest?.ToModel()));
    }
}
