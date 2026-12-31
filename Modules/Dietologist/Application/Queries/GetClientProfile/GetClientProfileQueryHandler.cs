using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Queries.GetAttentionSignals;
using FoodDiary.Modules.Dietologist.Application.Mappings;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Queries.GetClientProfile;

public sealed class GetClientProfileQueryHandler(
    IDietologistInvitationReadModelRepository invitations,
    ICurrentUserAccessService currentUserAccessService,
    AttentionSignalReader signals,
    TimeProvider timeProvider)
    : IQueryHandler<GetClientProfileQuery, Result<ClientProfileModel>> {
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

        // The final read ties counts to the same invitation and rejects changes made while reading metrics.
        ClientOverviewReadModel? overview = await invitations.GetActiveClientOverviewAsync(
            clientId.Value, actor.Value, cancellationToken);
        if (overview?.InvitationId != invitation.InvitationId) {
            return Result.Failure<ClientProfileModel>(DietologistErrors.AccessDenied);
        }
        if (overview.Permissions != invitation.Permissions) {
            return Result.Failure<ClientProfileModel>(DietologistErrors.PermissionDenied);
        }
        if (!LocalCalendar.TryResolve(overview.TimeZoneId, offsetMinutes: null, out TimeZoneInfo zone)) {
            return Result.Failure<ClientProfileModel>(Errors.Validation.Invalid(nameof(overview.TimeZoneId), "Unknown time zone."));
        }

        return Result.Success(new ClientProfileModel(
            client, permissions.ShareProfile ? overview.TimeZoneId : null, LocalCalendar.DateAt(nowUtc, zone),
            visible, overview.OpenTaskCount, overview.CompletedTaskCount));
    }
}
