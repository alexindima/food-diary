namespace FoodDiary.Modules.Notifications.Infrastructure.Services;

internal sealed class WebPushDeliveryInterruptedException(
    IReadOnlyCollection<Guid> completedSubscriptionIds, OperationCanceledException cause, CancellationToken cancellationToken)
    : OperationCanceledException("Web push delivery was interrupted after partial success.", cause, cancellationToken) {
    public IReadOnlyCollection<Guid> CompletedSubscriptionIds { get; } = completedSubscriptionIds;
}
