using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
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
    TimeProvider timeProvider,
    IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetAttentionSignalsQuery, Result<IReadOnlyList<AttentionSignalModel>>> {
    private static readonly ReadSnapshotBudget Budget = new(TimeSpan.FromSeconds(10), MaximumQueries: 10);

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

        return await snapshots.ExecuteAsync(Budget,
            token => ReadSignalsAsync(dietologistIdResult.Value, query, token), cancellationToken);
    }

    private async Task<Result<IReadOnlyList<AttentionSignalModel>>> ReadSignalsAsync(
        UserId dietologistId, GetAttentionSignalsQuery query, CancellationToken cancellationToken) {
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
