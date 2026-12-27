using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;

namespace FoodDiary.Modules.Fasting.Application.Services;

internal static class FastingNotificationWindow {
    // These are elapsed hours from a UTC instant. Catch up at most one 24-hour
    // cycle, excluding both the previously committed instant and the lower bound.
    public static bool IsDue(FastingOccurrence occurrence, int hour, DateTime nowUtc) =>
        IsDue(occurrence.StartedAtUtc, occurrence.NotificationsProcessedThroughUtc, hour, nowUtc);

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
