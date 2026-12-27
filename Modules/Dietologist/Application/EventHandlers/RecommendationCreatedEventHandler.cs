using FoodDiary.Modules.Dietologist.Domain.Events;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Dietologist.Application.EventHandlers;

public sealed class RecommendationCreatedEventHandler(
    INotificationClientRefreshService notificationClientRefreshService,
    INotificationWriter notificationWriter,
    RecommendationAuthorLabels authors,
    IPostCommitActionQueue postCommitActionQueue)
    : INotificationHandler<NotificationEnvelope<RecommendationCreatedDomainEvent>> {
    public async Task Handle(NotificationEnvelope<RecommendationCreatedDomainEvent> notification, CancellationToken cancellationToken) {
        RecommendationCreatedDomainEvent domainEvent = notification.Value;
        string dietologistName = await authors.ResolveAsync(domainEvent, cancellationToken);

        NotificationRequest createdNotification = DietologistNotificationFactory.CreateNewRecommendation(
            domainEvent.ClientUserId,
            dietologistName,
            domainEvent.RecommendationId.Value.ToString());

        await notificationWriter.AddAsync(createdNotification, cancellationToken: cancellationToken);
        DietologistNotificationPostCommitActions.EnqueueUnreadCountPush(
            postCommitActionQueue,
            notificationClientRefreshService,
            domainEvent.ClientUserId,
            pushChanged: false);
    }
}
