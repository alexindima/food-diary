using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Application.Common;
using FoodDiary.Modules.Notifications.Application.Mappings;
using FoodDiary.Modules.Notifications.Application.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Results;

namespace FoodDiary.Modules.Notifications.Application.Queries.GetNotificationOverview;

public sealed class GetNotificationOverviewQueryHandler(
    INotificationUserContextService userContexts,
    INotificationReadModelRepository notifications,
    INotificationTextRenderer renderer,
    IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetNotificationOverviewQuery, Result<NotificationOverviewModel>> {
    private const int FeedLimit = 50;
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 3);

    public Task<Result<NotificationOverviewModel>> Handle(GetNotificationOverviewQuery query, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(SnapshotBudget, token => ReadAsync(query, token), cancellationToken);

    private async Task<Result<NotificationOverviewModel>> ReadAsync(GetNotificationOverviewQuery query, CancellationToken cancellationToken) {
        Result<NotificationUserContext> resolved = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId, userContexts.GetAsync, static context => context.UserId.Value, cancellationToken);
        if (resolved.IsFailure) {
            return Result.Failure<NotificationOverviewModel>(resolved.Error);
        }

        NotificationUserContext context = resolved.Value;
        IReadOnlyList<NotificationReadModel> items = await notifications.GetByUserReadModelsAsync(
            context.UserId, context.ExcludedType, FeedLimit, cancellationToken);
        // The visible feed is complete only on a short page. Older unread items still count.
        int unreadCount = items.Count < FeedLimit
            ? items.Count(static item => !item.IsRead)
            : await notifications.GetVisibleUnreadCountAsync(context.UserId, context.ExcludedType, cancellationToken);
        return Result.Success(new NotificationOverviewModel(items.ToFeed(renderer, context.Language), unreadCount));
    }
}
