using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Fasting.Domain.Enums;

namespace FoodDiary.Modules.Fasting.Application.Services;

internal static class FastingNotificationWindow {
    // A target is a reminder. Only an explicit transition starts another occurrence.
    public static bool IsDue(FastingOccurrence occurrence, int hour, DateTime nowUtc) =>
        occurrence.Status == FastingOccurrenceStatus.Active && FastingOccurrenceKinds.IsFasting(occurrence.Kind) &&
        IsDue(occurrence.StartedAtUtc, occurrence.NotificationsProcessedThroughUtc, hour, nowUtc);

    // Catch up at most 24 elapsed hours from a UTC instant, excluding the previous commit and the lower bound.
    internal static bool IsDue(DateTime start, DateTime? processedThrough, int hour, DateTime nowUtc) {
        return IsWithinWindow(nowUtc - start, hour) &&
               (processedThrough is not { } throughUtc ||
                hour * TimeSpan.TicksPerHour > (throughUtc - start).Ticks);
    }

    public static bool IsWithinWindow(TimeSpan elapsed, int hour) {
        long elapsedTicks = elapsed.Ticks;
        if (hour < 0 || elapsedTicks < 0 || hour > elapsedTicks / TimeSpan.TicksPerHour) {
            return false;
        }

        long dueTicks = hour * TimeSpan.TicksPerHour;
        return elapsedTicks - dueTicks < TimeSpan.TicksPerDay;
    }
}
