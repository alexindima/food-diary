using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Common;

public interface IWebPushNotificationSender {
    // A paused transport must leave durable work untouched. An empty audience is a completed delivery.
    bool IsDeliveryPaused => false;

    Task SendAsync(Notification notification, CancellationToken cancellationToken = default);

    async Task<WebPushDeliveryOutcome> SendBatchAsync(Notification notification, IReadOnlySet<Guid> completedSubscriptionIds,
        CancellationToken cancellationToken = default) {
        await SendAsync(notification, cancellationToken);
        return WebPushDeliveryOutcome.Skipped;
    }
}
