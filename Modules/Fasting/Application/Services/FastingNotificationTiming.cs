using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;

namespace FoodDiary.Modules.Fasting.Application.Services;

public readonly record struct FastingNotificationTiming(
    DateTime StartedAtUtc, DateTime? ProcessedThroughUtc, int? TargetHours, bool HasCheckIn) {

    // A matching time is only a candidate. The handler checks the current aggregate and check-ins before staging.
    public bool MayBeDue(FastingReminderSchedule delays, DateTime nowUtc) {
        if (!HasCheckIn) {
            foreach (int hour in delays.DueHours) {
                if (IsDue(hour, nowUtc)) {
                    return true;
                }
            }
        }

        return TargetHours is { } target && IsDue(target, nowUtc);
    }

    private bool IsDue(int hour, DateTime nowUtc) =>
        FastingNotificationWindow.IsDue(StartedAtUtc, ProcessedThroughUtc, hour, nowUtc);
}
