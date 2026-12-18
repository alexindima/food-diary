using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Dietologist.Infrastructure.Persistence;

internal sealed class DietologistDeliveryReader(DietologistDbContext context) : IDietologistDeliveryReader {
    public Task<bool> IsPendingInvitationAsync(DietologistInvitationId id, string recipient, DateTime nowUtc,
        CancellationToken cancellationToken) =>
        context.DietologistInvitations.AsNoTracking().AnyAsync(invitation =>
            invitation.Id == id && invitation.Status == DietologistInvitationStatus.Pending &&
            invitation.DietologistEmail == recipient && invitation.ExpiresAtUtc > nowUtc, cancellationToken);

    public Task<bool> IsCurrentTaskAsync(ClientTaskId id, UserId clientId, DietologistInvitationId invitationId,
        DateTime dueAtUtc, DateTime? statusChangedAtUtc, CancellationToken cancellationToken) =>
        context.ClientTasks.AsNoTracking().AnyAsync(task =>
            task.Id == id && task.ClientUserId == clientId && task.InvitationId == invitationId &&
            task.Status == ClientTaskStatus.Open && task.StatusChangedAtUtc == statusChangedAtUtc &&
            task.DueAtUtc == dueAtUtc && task.DueReminderSentAtUtc != null &&
            context.DietologistInvitations.AsNoTracking().Any(invitation =>
                invitation.Id == invitationId && invitation.ClientUserId == clientId &&
                invitation.DietologistUserId == task.DietologistUserId &&
                invitation.Status == DietologistInvitationStatus.Accepted), cancellationToken);
}
