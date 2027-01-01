using System.Collections.ObjectModel;

namespace FoodDiary.Modules.Notifications.Presentation.Responses;

public sealed record NotificationOverviewHttpResponse(
    IReadOnlyList<NotificationHttpResponse> Items,
    int UnreadCount) {
    public IReadOnlyDictionary<string, int> UnreadByCategory { get; init; } = ReadOnlyDictionary<string, int>.Empty;
    public string? NextCursor { get; init; }
    public string Version { get; init; } = string.Empty;
    public string Snapshot { get; init; } = string.Empty;
}
