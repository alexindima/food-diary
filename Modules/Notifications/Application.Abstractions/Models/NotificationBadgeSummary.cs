using System.Globalization;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Models;

public sealed record NotificationBadgeSummary(int Count, long Membership) {
    // The closed inbox only needs changes to the visible unread set, including replacements at the same count.
    public string Version => string.Create(CultureInfo.InvariantCulture, $"badge.{Count}.{Membership}");
}
