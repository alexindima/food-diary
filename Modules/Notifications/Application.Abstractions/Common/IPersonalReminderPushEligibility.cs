using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Common;

public interface IPersonalReminderPushEligibility {
    Task<bool> CanDeliverAsync(
        UserId userId, string type, string? referenceId, DateTime createdOnUtc, DateTime nowUtc, CancellationToken cancellationToken);
}
