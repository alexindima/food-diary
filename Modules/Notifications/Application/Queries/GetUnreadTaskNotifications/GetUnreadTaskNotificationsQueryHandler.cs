using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Results;

namespace FoodDiary.Modules.Notifications.Application.Queries.GetUnreadTaskNotifications;

public sealed class GetUnreadTaskNotificationsQueryHandler(
    INotificationUserContextService userContexts,
    INotificationInboxReader notifications)
    : IQueryHandler<GetUnreadTaskNotificationsQuery, Result<IReadOnlyList<Guid>>> {
    public async Task<Result<IReadOnlyList<Guid>>> Handle(GetUnreadTaskNotificationsQuery query, CancellationToken cancellationToken) {
        if (query.TaskId == Guid.Empty) {
            return Result.Failure<IReadOnlyList<Guid>>(NotificationErrors.InvalidFeedRequest);
        }

        Result<NotificationUserContext> resolved = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId, userContexts.GetAsync, static context => context.UserId.Value, cancellationToken);
        if (resolved.IsFailure) {
            return Result.Failure<IReadOnlyList<Guid>>(resolved.Error);
        }

        return Result.Success(await notifications.GetUnreadTaskIdsAsync(
            resolved.Value.UserId, resolved.Value.ExcludedType, query.TaskId, cancellationToken));
    }
}
