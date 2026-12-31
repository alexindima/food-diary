using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.AttentionSignals.Queries.GetAttentionSignals;

public sealed class GetAttentionSignalsQueryHandler(
    IDietologistInvitationReadService invitationReadService,
    AttentionSignalReader signals,
    ICurrentUserAccessService currentUserAccessService,
    TimeProvider timeProvider)
    : IQueryHandler<GetAttentionSignalsQuery, Result<IReadOnlyList<AttentionSignalModel>>> {
    public async Task<Result<IReadOnlyList<AttentionSignalModel>>> Handle(
        GetAttentionSignalsQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> dietologistIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (dietologistIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<IReadOnlyList<AttentionSignalModel>>(dietologistIdResult);
        }

        UserId dietologistId = dietologistIdResult.Value;
        Result<IReadOnlyList<ClientSummaryModel>> clientsResult = await invitationReadService.GetMyClientsAsync(
            dietologistId,
            cancellationToken);
        if (clientsResult.IsFailure) {
            return Result.Failure<IReadOnlyList<AttentionSignalModel>>(clientsResult.Error);
        }

        return Result.Success(await signals.ReadAsync(
            dietologistId, clientsResult.Value, query, timeProvider.GetUtcNow().UtcDateTime, cancellationToken));
    }
}
