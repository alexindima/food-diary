using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Audit.Contracts.Audit.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Policies;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.AttentionSignals.Queries.GetAttentionSignals;

public sealed class GetAttentionSignalsQueryHandler(
    IDietologistInvitationReadService invitationReadService,
    IAttentionSignalMetricsReadService metricsReadService,
    IAuditEntryReadService auditReadService,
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

        DateTime nowUtc = timeProvider.GetUtcNow().UtcDateTime;
        int lookbackDays = Math.Clamp(query.LookbackDays, 7, 90);
        IReadOnlyList<AttentionSignalMetricsReadModel> metrics = await metricsReadService.GetAsync(
            [.. clientsResult.Value.Select(client => new UserId(client.UserId))],
            nowUtc.Date.AddDays(-(lookbackDays - 1)),
            nowUtc.Date,
            cancellationToken);
        IReadOnlyDictionary<Guid, AttentionSignalMetricsReadModel> metricsByClient =
            metrics.ToDictionary(item => item.ClientUserId);
        var signals = new List<AttentionSignalModel>();
        foreach (ClientSummaryModel client in clientsResult.Value) {
            if (metricsByClient.TryGetValue(client.UserId, out AttentionSignalMetricsReadModel? clientMetrics)) {
                AttentionSignalPolicy.AddClientSignals(signals, client, clientMetrics, query, nowUtc);
            }
        }

        IReadOnlyDictionary<string, AttentionSignalState> states = await AttentionSignalAudit.ReadLatestAsync(
            auditReadService, dietologistId, signals, cancellationToken);
        IReadOnlyList<AttentionSignalModel> visible = [
            .. signals
                .Where(signal => !states.TryGetValue(signal.Id, out AttentionSignalState? state) || state.IsVisibleAt(nowUtc))
                .OrderByDescending(signal => AttentionSignalPolicy.SeverityOrder(signal.Severity))
                .ThenByDescending(signal => signal.DetectedAtUtc),
        ];
        return Result.Success(visible);
    }
}
