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
    INotificationInboxReader notifications,
    INotificationTextRenderer renderer,
    IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetNotificationOverviewQuery, Result<NotificationOverviewModel>> {
    private const int FeedLimit = 50;
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 3);

    public Task<Result<NotificationOverviewModel>> Handle(GetNotificationOverviewQuery query, CancellationToken cancellationToken) {
        if (query.PageSize is < 1 or > FeedLimit || !NotificationCategories.IsValid(query.Category) ||
            !NotificationPageCursor.TryParse(query.Cursor, out NotificationPageCursor? cursor)) {
            return Task.FromResult(Result.Failure<NotificationOverviewModel>(NotificationErrors.InvalidFeedRequest));
        }
        return snapshots.ExecuteAsync(SnapshotBudget, token => ReadAsync(query, cursor, token), cancellationToken);
    }

    private async Task<Result<NotificationOverviewModel>> ReadAsync(
        GetNotificationOverviewQuery query, NotificationPageCursor? cursor, CancellationToken cancellationToken) {
        Result<NotificationUserContext> resolved = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId, userContexts.GetAsync, static context => context.UserId.Value, cancellationToken);
        if (resolved.IsFailure) {
            return Result.Failure<NotificationOverviewModel>(resolved.Error);
        }

        NotificationUserContext context = resolved.Value;
        IReadOnlyList<NotificationReadModel> items = await notifications.GetPageAsync(
            context.UserId, context.ExcludedType, query.Category, query.UnreadOnly, cursor, query.PageSize + 1, cancellationToken);
        NotificationInboxSummary summary = items.Count == 0 && cursor is null && !query.UnreadOnly && query.Category is null
            ? new NotificationInboxSummary(0, 0, NotificationCategories.All.ToDictionary(key => key, _ => 0, StringComparer.Ordinal))
            : await notifications.GetSummaryAsync(context.UserId, context.ExcludedType, query.Category, cancellationToken);
        string? nextCursor = null;
        if (items.Count > query.PageSize) {
            items = [.. items.Take(query.PageSize)];
            NotificationReadModel last = items[^1];
            nextCursor = new NotificationPageCursor(last.CreatedAtUtc, last.Id).ToString();
        }
        return Result.Success(new NotificationOverviewModel(items.ToFeed(renderer, context.Language), summary.UnreadCount,
            summary.UnreadByCategory, nextCursor, summary.Version, summary.Snapshot));
    }
}
