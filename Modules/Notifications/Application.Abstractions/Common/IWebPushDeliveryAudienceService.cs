using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Common;

public interface IWebPushDeliveryAudienceService {
    Task<bool> HasActiveAudienceAsync(UserId userId, string notificationType, DateTime utcNow, CancellationToken cancellationToken);

    Task<IReadOnlyList<WebPushDeliverySubscription>> GetActiveAudienceAsync(
        UserId userId,
        string notificationType,
        DateTime utcNow,
        CancellationToken cancellationToken);

    Task RemoveInvalidSubscriptionsAsync(
        UserId userId,
        IReadOnlyCollection<WebPushDeliverySubscription> subscriptions,
        CancellationToken cancellationToken);
}
