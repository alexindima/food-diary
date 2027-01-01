using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Application.Models;
using FoodDiary.Modules.Notifications.Application.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;

namespace FoodDiary.Modules.Notifications.Application.Queries.GetUnreadCount;

public sealed class GetUnreadCountQueryHandler(
    INotificationInboxReader notifications,
    INotificationUserContextService notificationUserContextService)
    : IQueryHandler<GetUnreadCountQuery, Result<NotificationCountModel>> {
    public async Task<Result<NotificationCountModel>> Handle(GetUnreadCountQuery query, CancellationToken cancellationToken) {
        Result<NotificationUserContext> contextResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId, notificationUserContextService.GetAsync, static context => context.UserId.Value, cancellationToken);
        if (contextResult.IsFailure) {
            return Result.Failure<NotificationCountModel>(contextResult.Error);
        }

        NotificationUserContext context = contextResult.Value;
        if (query.BadgeOnly) {
            NotificationBadgeSummary badge = await notifications.GetUnreadBadgeAsync(
                context.UserId, context.ExcludedType, cancellationToken);
            return Result.Success(new NotificationCountModel(badge.Count, badge.Version));
        }

        NotificationInboxSummary summary = await notifications.GetSummaryAsync(
            context.UserId, context.ExcludedType, category: null, cancellationToken);
        return Result.Success(new NotificationCountModel(summary.UnreadCount, summary.Version));
    }
}
