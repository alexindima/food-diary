using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using System.Globalization;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;

namespace FoodDiary.Modules.Fasting.Application.Services;

internal static class FastingCheckInReminderPlanner {
    public static IReadOnlyList<string> GetDueReferenceIds(
        FastingOccurrence occurrence,
        IReadOnlyList<FastingCheckIn>? checkIns,
        DateTime nowUtc,
        FastingReminderSchedule reminderDelays) {
        if (HasExistingCheckIn(occurrence, checkIns)) {
            return [];
        }

        return [.. reminderDelays.DueHours
            .Where(hour => FastingNotificationWindow.IsDue(occurrence, hour, nowUtc))
            .Select(hour => Reference(occurrence.Id.Value, hour))];
    }

    public static string Reference(Guid occurrenceId, int hour) =>
        string.Create(CultureInfo.InvariantCulture, $"fasting-check-in-reminder:{occurrenceId}:{hour}");

    private static bool HasExistingCheckIn(FastingOccurrence occurrence, IReadOnlyList<FastingCheckIn>? checkIns) =>
        checkIns is { Count: > 0 } || occurrence.CheckInAtUtc.HasValue;
}
