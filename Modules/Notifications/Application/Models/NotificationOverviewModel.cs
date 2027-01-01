namespace FoodDiary.Modules.Notifications.Application.Models;

public sealed record NotificationOverviewModel(
    IReadOnlyList<NotificationModel> Items,
    int UnreadCount,
    IReadOnlyDictionary<string, int> UnreadByCategory,
    string? NextCursor,
    string Version,
    string Snapshot);
