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
        return new ClientTaskReminderTarget(task.Id.Value, invitation.Value, due, task.StatusChangedAtUtc).ToReference();
    }

    public Task<bool> CanDeliverAsync(UserId userId, string referenceId, DateTime nowUtc, CancellationToken cancellationToken) {
        var target = ClientTaskReminderTarget.Parse(referenceId);
        if (target is null || target.DueAtUtc <= nowUtc) {
            return Task.FromResult(false);
        }
        return reader.IsCurrentTaskAsync(new ClientTaskId(target.TaskId), userId, new DietologistInvitationId(target.InvitationId),
            target.DueAtUtc, target.StatusChangedAtUtc, cancellationToken);
    }

    public Task<bool> CanDeliverAsync(Guid invitationId, string recipient, DateTime nowUtc, CancellationToken cancellationToken) =>
        reader.IsPendingInvitationAsync(new DietologistInvitationId(invitationId), recipient.Trim().ToLowerInvariant(), nowUtc, cancellationToken);
}
