using FoodDiary.Modules.Notifications.Application.Mappings;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Application.Common;
using FoodDiary.Modules.Notifications.Application.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;

namespace FoodDiary.Modules.Notifications.Application.Queries.GetNotifications;

public sealed class GetNotificationsQueryHandler(
    INotificationUserContextService notificationUserContextService,
    INotificationReadModelRepository notificationReadModelRepository, INotificationTextRenderer notificationTextRenderer)
    : IQueryHandler<GetNotificationsQuery, Result<IReadOnlyList<NotificationModel>>> {
    public async Task<Result<IReadOnlyList<NotificationModel>>> Handle(
        GetNotificationsQuery query, CancellationToken cancellationToken) {
        Result<NotificationUserContext> contextResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId, notificationUserContextService.GetAsync, static context => context.UserId.Value, cancellationToken);
        if (contextResult.IsFailure) {
            return Result.Failure<IReadOnlyList<NotificationModel>>(contextResult.Error);
        }

        NotificationUserContext context = contextResult.Value;
        IReadOnlyList<NotificationReadModel> notifications = await notificationReadModelRepository
            .GetByUserReadModelsAsync(context.UserId, context.ExcludedType, cancellationToken: cancellationToken);
        return Result.Success<IReadOnlyList<NotificationModel>>([.. notifications.Select(notification => notification.ToModel(
            notificationTextRenderer.RenderFromPayload(notification.Type, notification.PayloadJson, context.Language)))]);
    }
}
