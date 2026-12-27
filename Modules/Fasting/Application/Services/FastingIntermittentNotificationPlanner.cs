using System.Globalization;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;

namespace FoodDiary.Modules.Fasting.Application.Services;

internal static class FastingIntermittentNotificationPlanner {
    public static string EatingReference(Guid occurrenceId, int cycle) =>
        string.Create(CultureInfo.InvariantCulture, $"eating-window-started:{occurrenceId}:{cycle}");

    public static string FastingReference(Guid occurrenceId, int cycle) =>
        string.Create(CultureInfo.InvariantCulture, $"fasting-window-started:{occurrenceId}:{cycle}");

    public static IReadOnlyList<FastingWindowNotificationPlan> GetDueNotifications(
        FastingOccurrence occurrence,
        FastingPlan plan,
        DateTime nowUtc) =>
        GetDueNotifications(FastingNotificationTiming.From(occurrence, plan), nowUtc);

    internal static IReadOnlyList<FastingWindowNotificationPlan> GetDueNotifications(
        FastingNotificationTiming occurrence, DateTime nowUtc) {
        int? fastHours = occurrence.FastHours ?? occurrence.TargetHours;
        int? eatingWindowHours = occurrence.EatingWindowHours;
        if (fastHours is not (> 0 and < 24) || eatingWindowHours != 24 - fastHours.Value) {
            return [];
        }

        TimeSpan elapsed = nowUtc - occurrence.StartedAtUtc;
        if (elapsed < TimeSpan.Zero) {
            return [];
        }

        var notifications = new List<FastingWindowNotificationPlan>();
        const int cycleLengthHours = 24;
        int completedCycles = elapsed.Days;
        for (int cycleIndex = Math.Max(0, completedCycles - 1); cycleIndex <= completedCycles; cycleIndex++) {
            AddEatingWindowNotification(occurrence, nowUtc, fastHours.Value, cycleLengthHours, cycleIndex, notifications);
            AddFastingWindowNotification(occurrence, nowUtc, cycleLengthHours, cycleIndex, notifications);
        }

        return notifications;
    }

    private static void AddEatingWindowNotification(
        FastingNotificationTiming occurrence,
        DateTime nowUtc,
        int fastHours,
        int cycleLengthHours,
        int cycleIndex,
        ICollection<FastingWindowNotificationPlan> notifications) {
        if (!occurrence.IsDue((cycleIndex * cycleLengthHours) + fastHours, nowUtc)) {
            return;
        }

        notifications.Add(new FastingWindowNotificationPlan(
            NotificationTypes.EatingWindowStarted,
            EatingReference(occurrence.OccurrenceId, cycleIndex + 1)));
    }

    private static void AddFastingWindowNotification(
        FastingNotificationTiming occurrence,
        DateTime nowUtc,
        int cycleLengthHours,
        int cycleIndex,
        ICollection<FastingWindowNotificationPlan> notifications) {
        if (!occurrence.IsDue((cycleIndex + 1) * cycleLengthHours, nowUtc)) {
            return;
        }

        notifications.Add(new FastingWindowNotificationPlan(
            NotificationTypes.FastingWindowStarted,
            FastingReference(occurrence.OccurrenceId, cycleIndex + 2)));
    }
}
