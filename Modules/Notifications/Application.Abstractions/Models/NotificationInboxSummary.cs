using System.Globalization;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Models;

public sealed record NotificationInboxSummary(int Total, long Membership, IReadOnlyDictionary<string, int> UnreadByCategory) {
    public int UnreadCount => UnreadByCategory.Values.Sum();

    // A read does not change membership, so individual reads do not invalidate subsequent bulk reads.
    public string? CategorySnapshot { get; init; }
    public string Snapshot => CategorySnapshot ?? string.Create(CultureInfo.InvariantCulture, $"{Total}.{Membership}");
    public string Version => string.Create(CultureInfo.InvariantCulture, $"{Total}.{Membership}.{UnreadCount}");

    public static string ForCategory(string category, int total, long membership) =>
        string.Create(CultureInfo.InvariantCulture, $"{category}.{total}.{membership}");
}
