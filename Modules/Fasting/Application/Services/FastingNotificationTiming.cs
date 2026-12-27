using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;

namespace FoodDiary.Modules.Fasting.Application.Services;

public readonly record struct FastingNotificationTiming(
    Guid OccurrenceId, DateTime StartedAtUtc, DateTime? ProcessedThroughUtc, int? TargetHours,
    FastingPlanType PlanType, int? FastHours, int? EatingWindowHours, bool HasCheckIn) {
    internal static FastingNotificationTiming From(FastingOccurrence occurrence, FastingPlan plan) =>
        new(occurrence.Id.Value, occurrence.StartedAtUtc, occurrence.NotificationsProcessedThroughUtc, occurrence.TargetHours,
            plan.Type, plan.IntermittentFastHours, plan.IntermittentEatingWindowHours, occurrence.CheckInAtUtc.HasValue);

    // A matching time is only a candidate. The handler checks the current aggregate and check-ins before staging.
    public bool MayBeDue(FastingReminderSchedule delays, DateTime nowUtc) {
        if (!HasCheckIn) {
            foreach (int hour in delays.DueHours) {
                if (IsDue(hour, nowUtc)) {
                    return true;
                }
            }
        }

        return PlanType == FastingPlanType.Intermittent
            ? FastingIntermittentNotificationPlanner.GetDueNotifications(this, nowUtc).Count != 0
            : TargetHours is { } target && IsDue(target, nowUtc);
    }

    internal bool IsDue(int hour, DateTime nowUtc) =>
        FastingNotificationWindow.IsDue(StartedAtUtc, ProcessedThroughUtc, hour, nowUtc);
}
