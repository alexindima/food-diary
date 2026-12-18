using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Common;

public interface IDietologistDeliveryReader {
    Task<bool> IsPendingInvitationAsync(DietologistInvitationId id, string recipient, DateTime nowUtc, CancellationToken cancellationToken);

    Task<bool> IsCurrentTaskAsync(ClientTaskId id, UserId clientId, DietologistInvitationId invitationId, DateTime dueAtUtc,
        DateTime? statusChangedAtUtc, CancellationToken cancellationToken);
}
