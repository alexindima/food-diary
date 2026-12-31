using System.Globalization;
using FoodDiary.Audit.Contracts.Audit.Common;
using FoodDiary.Audit.Contracts.Audit.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.AttentionSignals;

internal static class AttentionSignalAudit {
    private const string TargetType = "AttentionSignal";
    private const string Acknowledged = "dietologist.attention.acknowledged";
    private const string Snoozed = "dietologist.attention.snoozed";

    public static Task RecordAsync(
        IAuditEntryWriter writer, UserId dietologistId, UserId clientId, string signalId,
        AttentionSignalState state, CancellationToken cancellationToken) {
        (string action, DateTime? untilUtc) = state switch {
            AttentionSignalState.Acknowledged acknowledged => (Acknowledged, acknowledged.SuppliedUntilUtc),
            AttentionSignalState.Snoozed snoozed => (Snoozed, snoozed.UntilUtc),
        };
        // Acknowledging resolves one observation. A snooze also covers subsequent
        // observations of this type within the same accepted relationship.
        string key = state is AttentionSignalState.Snoozed ? SnoozeKey(signalId) : signalId;
        return writer.AddAsync(
            dietologistId, clientId.Value, action, TargetType, key,
            untilUtc?.ToString("O", CultureInfo.InvariantCulture), cancellationToken);
    }

    public static async Task<IReadOnlyDictionary<string, AttentionSignalState>> ReadLatestAsync(
        IAuditEntryReadService reader, UserId dietologistId, IReadOnlyList<AttentionSignalModel> signals,
        IReadOnlyList<ClientSummaryModel> clients, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        var states = new Dictionary<string, AttentionSignalState>(StringComparer.Ordinal);
        if (signals.Count == 0) {
            return states;
        }

        var accepted = clients.ToDictionary(client => client.UserId, client => client.AcceptedAtUtc);
        var targets = new Dictionary<string, AttentionSignalModel>(StringComparer.Ordinal);
        foreach (AttentionSignalModel signal in signals) {
            targets[signal.Id] = signal;
            targets[SnoozeKey(signal.Id)] = signal;
            // Keep actions made before invitation-scoped IDs only for the same relationship.
            targets[string.Create(CultureInfo.InvariantCulture,
                $"{signal.Type}:{signal.ClientUserId:N}:{signal.DetectedAtUtc:yyyyMMdd}")] = signal;
        }
        IReadOnlyList<AuditEntryReadModel> entries = await reader.GetLatestForTargetsAsync(
            dietologistId.Value, TargetType, [.. targets.Keys], cancellationToken);
        foreach (AuditEntryReadModel entry in entries.OrderByDescending(item => item.CreatedAtUtc).ThenByDescending(item => item.Id)) {
            if (entry.ActorUserId != dietologistId.Value ||
                !string.Equals(entry.TargetType, TargetType, StringComparison.Ordinal) ||
                entry.TargetId is not { } signalId || !targets.TryGetValue(signalId, out AttentionSignalModel? signal) ||
                entry.SubjectClientUserId != signal.ClientUserId || entry.CreatedAtUtc < accepted[signal.ClientUserId]) {
                continue;
            }

            // Unknown actions and unreadable legacy dates must not suppress a signal.
            AttentionSignalState? state = entry.Action switch {
                Acknowledged => new AttentionSignalState.Acknowledged(),
                Snoozed when DateTime.TryParse(entry.Metadata, CultureInfo.InvariantCulture,
                    DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal | DateTimeStyles.NoCurrentDateDefault,
                    out DateTime untilUtc) =>
                    new AttentionSignalState.Snoozed(untilUtc),
                _ => null,
            };
            if (state is not null) {
                states.TryAdd(signal.Id, state);
            }
        }
        return states;
    }

    private static string SnoozeKey(string signalId) => signalId[..signalId.LastIndexOf(':', StringComparison.Ordinal)];
}
