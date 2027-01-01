using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Common;

public interface INotificationInboxReader {
    Task<IReadOnlyList<NotificationReadModel>> GetPageAsync(
        UserId owner, string? excludedType, string? category, bool unreadOnly, NotificationPageCursor? cursor,
        int limit, CancellationToken cancellationToken);

    Task<NotificationInboxSummary> GetSummaryAsync(
        UserId owner, string? excludedType, string? category, CancellationToken cancellationToken);

    Task<NotificationBadgeSummary> GetUnreadBadgeAsync(UserId owner, string? excludedType, CancellationToken cancellationToken);

    Task<IReadOnlyList<Guid>> GetUnreadTaskIdsAsync(
        UserId owner, string? excludedType, Guid taskId, CancellationToken cancellationToken);
}
