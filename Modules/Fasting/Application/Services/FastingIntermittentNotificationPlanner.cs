using System.Globalization;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;

namespace FoodDiary.Modules.Fasting.Application.Services;

internal static class FastingIntermittentNotificationPlanner {
    public static IReadOnlyList<FastingWindowNotificationPlan> GetDueNotifications(
        FastingOccurrence occurrence,
        FastingPlan plan,
        DateTime nowUtc) {
        int? fastHours = plan.IntermittentFastHours ?? occurrence.TargetHours;
        int? eatingWindowHours = plan.IntermittentEatingWindowHours;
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
        FastingOccurrence occurrence,
        DateTime nowUtc,
        int fastHours,
        int cycleLengthHours,
        int cycleIndex,
        ICollection<FastingWindowNotificationPlan> notifications) {
        if (!FastingNotificationWindow.IsDue(occurrence, (cycleIndex * cycleLengthHours) + fastHours, nowUtc)) {
            return;
        }

        notifications.Add(new FastingWindowNotificationPlan(
            NotificationTypes.EatingWindowStarted,
            string.Create(CultureInfo.InvariantCulture, $"eating-window-started:{occurrence.Id.Value}:{cycleIndex + 1}")));
    }

    private static void AddFastingWindowNotification(
        FastingOccurrence occurrence,
        DateTime nowUtc,
        int cycleLengthHours,
        int cycleIndex,
        ICollection<FastingWindowNotificationPlan> notifications) {
        if (!FastingNotificationWindow.IsDue(occurrence, (cycleIndex + 1) * cycleLengthHours, nowUtc)) {
            return;
        }

        notifications.Add(new FastingWindowNotificationPlan(
            NotificationTypes.FastingWindowStarted,
            $"fasting-window-started:{occurrence.Id.Value}:{(cycleIndex + 2).ToString(CultureInfo.InvariantCulture)}"));
    }
}
