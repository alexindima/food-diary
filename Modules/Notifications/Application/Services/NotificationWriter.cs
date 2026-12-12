using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;

namespace FoodDiary.Modules.Notifications.Application.Services;

public sealed class NotificationWriter(
    INotificationWriteRepository notificationRepository,
    INotificationWebPushOutbox webPushOutbox,
    IWebPushDeliveryAudienceService deliveryAudienceService,
    TimeProvider timeProvider) : INotificationWriter {
    public async Task AddAsync(
        NotificationRequest request,
        bool sendWebPush = false,
        CancellationToken cancellationToken = default) {
        NotificationIntent intent = request.Intent;
        var notification = Notification.Create(request.UserId, intent.Type, intent.PayloadJson, intent.ReferenceId);
        await notificationRepository.AddAsync(notification, cancellationToken);

        if (!sendWebPush) {
            return;
        }

        if (await deliveryAudienceService.HasActiveAudienceAsync(
                notification.UserId, notification.Type, timeProvider.GetUtcNow().UtcDateTime, cancellationToken)) {
            await webPushOutbox.EnqueueAsync(notification.Id, cancellationToken);
        }
    }
}
