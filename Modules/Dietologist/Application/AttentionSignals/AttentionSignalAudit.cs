using System.Globalization;
using FoodDiary.Audit.Contracts.Audit.Common;
using FoodDiary.Audit.Contracts.Audit.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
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
        return writer.AddAsync(
            dietologistId, clientId.Value, action, TargetType, signalId,
            untilUtc?.ToString("O", CultureInfo.InvariantCulture), cancellationToken);
    }

    public static async Task<IReadOnlyDictionary<string, AttentionSignalState>> ReadLatestAsync(
        IAuditEntryReadService reader, UserId dietologistId, IReadOnlyList<AttentionSignalModel> signals,
        CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        var states = new Dictionary<string, AttentionSignalState>(StringComparer.Ordinal);
        if (signals.Count == 0) {
            return states;
        }

        IReadOnlyList<AuditEntryReadModel> entries = await reader.GetLatestForTargetsAsync(
            dietologistId.Value, TargetType, [.. signals.Select(signal => signal.Id)], cancellationToken);
        foreach (AuditEntryReadModel entry in entries) {
            if (entry.ActorUserId != dietologistId.Value ||
                !string.Equals(entry.TargetType, TargetType, StringComparison.Ordinal) ||
                entry.TargetId is not { } signalId) {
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
                states.TryAdd(signalId, state);
            }
        }
        return states;
    }
}
