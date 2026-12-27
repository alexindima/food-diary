using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;

namespace FoodDiary.Modules.Notifications.Application.Queries.GetUnreadCount;

public sealed class GetUnreadCountQueryHandler(
    INotificationReadModelRepository notificationReadModelRepository,
    INotificationUserContextService notificationUserContextService)
    : IQueryHandler<GetUnreadCountQuery, Result<int>> {
    public async Task<Result<int>> Handle(GetUnreadCountQuery query, CancellationToken cancellationToken) {
        Result<NotificationUserContext> contextResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId, notificationUserContextService.GetAsync, static context => context.UserId.Value, cancellationToken);
        if (contextResult.IsFailure) {
            return Result.Failure<int>(contextResult.Error);
        }

        int count = await notificationReadModelRepository.GetVisibleUnreadCountAsync(
            contextResult.Value.UserId, contextResult.Value.ExcludedType, cancellationToken);
        return Result.Success(count);
    }
}
