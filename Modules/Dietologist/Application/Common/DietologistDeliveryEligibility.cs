using System.Globalization;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Common;

internal sealed class DietologistDeliveryEligibility(IDietologistDeliveryReader reader)
    : IClientTaskPushEligibility, IInvitationEmailEligibility {
    public static string CreateReminderReference(ClientTask task) {
        if (task.InvitationId is not { } invitation || task.DueAtUtc is not { } due) {
            throw new InvalidOperationException("A task reminder requires the original invitation and deadline.");
        }
        // PostgreSQL stores microseconds. Include the status version so a reopen cannot revive an older push.
        return string.Create(CultureInfo.InvariantCulture,
            $"v1:{task.Id.Value:N}:{invitation.Value:N}:{due.Ticks / TimeSpan.TicksPerMicrosecond}:{task.StatusChangedAtUtc?.Ticks / TimeSpan.TicksPerMicrosecond}");
    }

    public Task<bool> CanDeliverAsync(UserId userId, string referenceId, DateTime nowUtc, CancellationToken cancellationToken) {
        string[] tokens = referenceId.Split(':');
        if (tokens.Length != 5 || tokens[0] is not "v1" ||
            !Guid.TryParseExact(tokens[1], "N", out Guid taskId) || taskId == Guid.Empty ||
            !Guid.TryParseExact(tokens[2], "N", out Guid invitationId) || invitationId == Guid.Empty ||
            ReadTimestamp(tokens[3]) is not { } due || due <= nowUtc) {
            return Task.FromResult(false);
        }
        DateTime? changed = ReadTimestamp(tokens[4]);
        if (changed is null && tokens[4].Length > 0) {
            return Task.FromResult(false);
        }
        return reader.IsCurrentTaskAsync(new ClientTaskId(taskId), userId, new DietologistInvitationId(invitationId),
            due, changed, cancellationToken);
    }

    public Task<bool> CanDeliverAsync(Guid invitationId, string recipient, DateTime nowUtc, CancellationToken cancellationToken) =>
        reader.IsPendingInvitationAsync(new DietologistInvitationId(invitationId), recipient.Trim().ToLowerInvariant(), nowUtc, cancellationToken);

    private static DateTime? ReadTimestamp(string value) =>
        long.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out long microseconds) &&
        microseconds <= DateTime.MaxValue.Ticks / TimeSpan.TicksPerMicrosecond
            ? new DateTime(microseconds * TimeSpan.TicksPerMicrosecond, DateTimeKind.Utc)
            : null;
}
