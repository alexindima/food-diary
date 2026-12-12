using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Common;

public interface IWebPushSubscriptionCleanup {
    Task DeleteExpiredAsync(UserId userId, DateTime utcNow, CancellationToken cancellationToken);

    Task DeleteInvalidAsync(UserId userId, WebPushDeliverySubscription subscription, CancellationToken cancellationToken);
}
