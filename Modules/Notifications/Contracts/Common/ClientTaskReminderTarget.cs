using System.Globalization;

namespace FoodDiary.Modules.Notifications.Contracts.Common;

public sealed record ClientTaskReminderTarget(Guid TaskId, Guid InvitationId, DateTime DueAtUtc, DateTime? StatusChangedAtUtc) {
    // PostgreSQL stores microseconds. The status version prevents a reopen from reviving an older push.
    public string ToReference() => string.Create(CultureInfo.InvariantCulture,
        $"v1:{TaskId:N}:{InvitationId:N}:{DueAtUtc.Ticks / TimeSpan.TicksPerMicrosecond}:{StatusChangedAtUtc?.Ticks / TimeSpan.TicksPerMicrosecond}");

    public static ClientTaskReminderTarget? Parse(string? referenceId) {
        if (referenceId?.Split(':') is not ["v1", var task, var invitation, var deadline, var version] ||
            !Guid.TryParseExact(task, "N", out Guid taskId) || taskId == Guid.Empty ||
            !Guid.TryParseExact(invitation, "N", out Guid invitationId) || invitationId == Guid.Empty ||
            ReadTimestamp(deadline) is not { } due) {
            return null;
        }

        DateTime? changed = ReadTimestamp(version);
        return changed is null && version.Length > 0
            ? null
            : new ClientTaskReminderTarget(taskId, invitationId, due, changed);
    }

    private static DateTime? ReadTimestamp(string value) =>
        long.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out long microseconds) &&
        microseconds <= DateTime.MaxValue.Ticks / TimeSpan.TicksPerMicrosecond
            ? new DateTime(microseconds * TimeSpan.TicksPerMicrosecond, DateTimeKind.Utc)
            : null;
}
