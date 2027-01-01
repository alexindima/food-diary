using System.Globalization;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Models;

public sealed record NotificationInboxSummary(int Total, long Membership, IReadOnlyDictionary<string, int> UnreadByCategory) {
    public int UnreadCount => UnreadByCategory.Values.Sum();

    // A read does not change membership, so individual reads do not invalidate subsequent bulk reads.
    public string Snapshot => string.Create(CultureInfo.InvariantCulture, $"{Total}.{Membership}");
    public string Version => string.Create(CultureInfo.InvariantCulture, $"{Snapshot}.{UnreadCount}");
}
