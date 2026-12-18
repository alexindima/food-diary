using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Contracts.Common;

public interface IClientTaskPushEligibility {
    Task<bool> CanDeliverAsync(UserId userId, string referenceId, DateTime nowUtc, CancellationToken cancellationToken);
}
