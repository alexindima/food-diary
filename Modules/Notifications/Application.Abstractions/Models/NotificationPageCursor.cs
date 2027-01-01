using System.Globalization;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Models;

public sealed record NotificationPageCursor(DateTime CreatedAtUtc, Guid Id) {
    public static bool TryParse(string? value, out NotificationPageCursor? cursor) {
        cursor = null;
        if (value is null) {
            return true;
        }

        int separator = value.IndexOf('.', StringComparison.Ordinal);
        if (separator is < 1 or > 19 ||
            !long.TryParse(value.AsSpan(0, separator), NumberStyles.None, CultureInfo.InvariantCulture, out long ticks) ||
            ticks <= 0 || ticks > DateTime.MaxValue.Ticks ||
            !Guid.TryParseExact(value.AsSpan(separator + 1), "N", out Guid id) || id == Guid.Empty) {
            return false;
        }

        cursor = new NotificationPageCursor(new DateTime(ticks, DateTimeKind.Utc), id);
        return true;
    }

    public override string ToString() => string.Create(CultureInfo.InvariantCulture, $"{CreatedAtUtc.Ticks}.{Id:N}");
}
