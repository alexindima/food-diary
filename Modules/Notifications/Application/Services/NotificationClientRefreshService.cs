using FoodDiary.Modules.Notifications.Application.Common;
using FoodDiary.Results;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Application.Services;

internal sealed class NotificationClientRefreshService(
    INotificationReadModelRepository notificationReadModelRepository,
    INotificationPusher notificationPusher,
    INotificationUserContextService userContext) : INotificationClientRefreshService {
    public async Task RefreshAsync(
        UserId userId,
        bool pushChanged,
        CancellationToken cancellationToken) {
        Result<NotificationUserContext> context = await userContext.GetAsync(userId, cancellationToken);
        if (context.IsFailure) {
            return;
        }

        int unreadCount = await notificationReadModelRepository
            .GetVisibleUnreadCountAsync(userId, context.Value.ExcludedType, cancellationToken);

        await notificationPusher
            .PushUnreadCountAsync(userId.Value, unreadCount, cancellationToken);

        if (pushChanged) {
            await notificationPusher
                .PushNotificationsChangedAsync(userId.Value, cancellationToken);
        }
    }
}
