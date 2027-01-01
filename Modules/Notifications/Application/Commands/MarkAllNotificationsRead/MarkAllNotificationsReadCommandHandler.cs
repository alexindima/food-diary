using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.Notifications.Application.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;

namespace FoodDiary.Modules.Notifications.Application.Commands.MarkAllNotificationsRead;

public sealed class MarkAllNotificationsReadCommandHandler(
    INotificationInboxWriter notifications,
    INotificationUserContextService userContexts,
    INotificationClientRefreshService notificationClientRefreshService,
    IPostCommitActionQueue postCommitActionQueue)
    : ICommandHandler<MarkAllNotificationsReadCommand, Result> {
    public async Task<Result> Handle(MarkAllNotificationsReadCommand command, CancellationToken cancellationToken) {
        if (!NotificationCategories.IsValid(command.Category) || command.Snapshot is { Length: > 64 } ||
            (command.Category is not null && string.IsNullOrWhiteSpace(command.Snapshot))) {
            return Result.Failure(NotificationErrors.InvalidFeedRequest);
        }
        Result<NotificationUserContext> resolved = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId, userContexts.GetAsync, static context => context.UserId.Value, cancellationToken);
        if (resolved.IsFailure) {
            return Result.Failure(resolved.Error);
        }

        NotificationUserContext context = resolved.Value;
        if (!await notifications.TryMarkReadAsync(
            context.UserId, context.ExcludedType, command.Category, command.Snapshot, cancellationToken)) {
            return Result.Failure(NotificationErrors.FeedChanged);
        }
        NotificationPostCommitActions.EnqueueUnreadCountPush(
            postCommitActionQueue,
            notificationClientRefreshService,
            context.UserId);
        return Result.Success();
    }
}
