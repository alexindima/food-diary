using System.Globalization;
using FoodDiary.Modules.Notifications.Domain.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Domain.ValueObjects;

public static class WebPushSubscriptionRevision {
    public static string From(WebPushSubscriptionId id, DateTime? modifiedOnUtc) =>
        string.Create(CultureInfo.InvariantCulture, $"{id.Value:N}.{modifiedOnUtc?.Ticks / TimeSpan.TicksPerMicrosecond ?? 0}");
}
