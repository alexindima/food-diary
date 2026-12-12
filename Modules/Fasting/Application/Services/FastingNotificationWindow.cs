using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;

namespace FoodDiary.Modules.Fasting.Application.Services;

internal static class FastingNotificationWindow {
    // These are elapsed hours from a UTC instant. Catch up at most one 24-hour
    // cycle, excluding both the previously committed instant and the lower bound.
    public static bool IsDue(FastingOccurrence occurrence, int hour, DateTime nowUtc) {
        long elapsedTicks = (nowUtc - occurrence.StartedAtUtc).Ticks;
        if (hour < 0 || elapsedTicks < 0 || hour > elapsedTicks / TimeSpan.TicksPerHour) {
            return false;
        }

        long dueTicks = hour * TimeSpan.TicksPerHour;
        return elapsedTicks - dueTicks < TimeSpan.TicksPerDay &&
               (occurrence.NotificationsProcessedThroughUtc is not { } throughUtc ||
                dueTicks > (throughUtc - occurrence.StartedAtUtc).Ticks);
    }
}
