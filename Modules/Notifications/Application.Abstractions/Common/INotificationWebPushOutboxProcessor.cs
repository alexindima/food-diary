namespace FoodDiary.Modules.Notifications.Application.Abstractions.Common;

public interface INotificationWebPushOutboxProcessor {
    bool IsDeliveryPaused => false;

    Task<int> ProcessDueAsync(int batchSize, CancellationToken cancellationToken = default);
}
