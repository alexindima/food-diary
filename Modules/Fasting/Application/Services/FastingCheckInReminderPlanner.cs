using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Notifications.Contracts.Common;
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
        new FastingCheckInTarget(occurrenceId, hour).ToReference();

    private static bool HasExistingCheckIn(FastingOccurrence occurrence, IReadOnlyList<FastingCheckIn>? checkIns) =>
        checkIns is { Count: > 0 } || occurrence.CheckInAtUtc.HasValue;
}
