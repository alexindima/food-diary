using System.Globalization;

namespace FoodDiary.Modules.Notifications.Contracts.Common;

public sealed record FastingCheckInTarget(Guid OccurrenceId, int Hour) {
    // Keep the original reference format for existing reminders and delivery deduplication.
    public string ToReference() =>
        string.Create(CultureInfo.InvariantCulture, $"fasting-check-in-reminder:{OccurrenceId:D}:{Hour}");

    public static FastingCheckInTarget? Parse(string? reference) =>
        reference?.Split(':') is ["fasting-check-in-reminder", var id, var hour] &&
        Guid.TryParseExact(id, "D", out Guid occurrenceId) && occurrenceId != Guid.Empty &&
        int.TryParse(hour, NumberStyles.None, CultureInfo.InvariantCulture, out int hours) && hours > 0
            ? new FastingCheckInTarget(occurrenceId, hours)
            : null;
}
