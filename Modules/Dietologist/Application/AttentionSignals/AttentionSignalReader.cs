using FoodDiary.Audit.Contracts.Audit.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Policies;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Queries.GetAttentionSignals;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.AttentionSignals;

public sealed class AttentionSignalReader(
    IAttentionSignalMetricsReadService metricsReadService,
    IAuditEntryReadService auditReadService) {
    internal async Task<IReadOnlyList<AttentionSignalModel>> ReadAsync(
        UserId dietologistId,
        IReadOnlyList<ClientSummaryModel> clients,
        GetAttentionSignalsQuery query,
        DateTime nowUtc,
        CancellationToken cancellationToken) {
        int lookbackDays = Math.Clamp(query.LookbackDays, 7, 90);
        IReadOnlyList<AttentionSignalMetricsReadModel> metrics = await metricsReadService.GetAsync(
            [.. clients.Select(client => new UserId(client.UserId))],
            nowUtc.Date.AddDays(-(lookbackDays - 1)),
            nowUtc.Date,
            cancellationToken);
        IReadOnlyDictionary<Guid, AttentionSignalMetricsReadModel> metricsByClient =
            metrics.ToDictionary(item => item.ClientUserId);
        var signals = new List<AttentionSignalModel>();
        foreach (ClientSummaryModel client in clients) {
            if (metricsByClient.TryGetValue(client.UserId, out AttentionSignalMetricsReadModel? clientMetrics)) {
                AttentionSignalPolicy.AddClientSignals(signals, client, clientMetrics, query, nowUtc);
            }
        }

        IReadOnlyDictionary<string, AttentionSignalState> states = await AttentionSignalAudit.ReadLatestAsync(
            auditReadService, dietologistId, signals, cancellationToken);
        return [
            .. signals
                .Where(signal => !states.TryGetValue(signal.Id, out AttentionSignalState? state) || state.IsVisibleAt(nowUtc))
                .OrderByDescending(signal => AttentionSignalPolicy.SeverityOrder(signal.Severity))
                .ThenByDescending(signal => signal.DetectedAtUtc),
        ];
    }
}
