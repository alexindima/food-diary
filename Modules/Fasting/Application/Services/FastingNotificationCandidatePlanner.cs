using System.Globalization;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;

namespace FoodDiary.Modules.Fasting.Application.Services;

internal static class FastingNotificationCandidatePlanner {
    public static IReadOnlyList<FastingNotificationCandidate> GetDueNotifications(
        FastingOccurrence occurrence,
        FastingPlan plan,
        IReadOnlyList<FastingCheckIn>? checkIns,
        DateTime nowUtc,
        FastingReminderSchedule reminderDelays) {
        var notifications = new List<FastingNotificationCandidate>();

        foreach (string referenceId in FastingCheckInReminderPlanner.GetDueReferenceIds(occurrence, checkIns, nowUtc, reminderDelays)) {
            notifications.Add(FastingNotificationCandidate.Create(
                occurrence,
                plan,
                NotificationTypes.FastingCheckInReminder,
                referenceId));
        }

        if (plan.Type == FastingPlanType.Intermittent) {
            notifications.AddRange(FastingIntermittentNotificationPlanner
                .GetDueNotifications(occurrence, plan, nowUtc)
                .Select(notification => FastingNotificationCandidate.Create(
                    occurrence,
                    plan,
                    notification.Type,
                    notification.ReferenceId)));
            return notifications;
        }

        FastingNotificationCandidate? completionNotification = GetCompletionNotification(occurrence, plan, nowUtc);
        if (completionNotification is not null) {
            notifications.Add(completionNotification);
        }

        return notifications;
    }

    private static FastingNotificationCandidate? GetCompletionNotification(
        FastingOccurrence occurrence,
        FastingPlan plan,
        DateTime nowUtc) {
        if (occurrence.TargetHours is not { } target || !FastingNotificationWindow.IsDue(occurrence, target, nowUtc)) {
            return null;
        }

        string referenceId = CompletionReference(occurrence.Id.Value, occurrence.DurationRevision);
        return FastingNotificationCandidate.Create(
            occurrence,
            plan,
            NotificationTypes.FastingCompleted,
            referenceId);
    }

    // Preserve deduplication of the original target across deployments.
    public static string CompletionReference(Guid occurrenceId, int durationRevision) =>
        durationRevision == 0
            ? $"fasting-completed:{occurrenceId}"
            : string.Create(CultureInfo.InvariantCulture, $"fasting-completed:{occurrenceId}:{durationRevision}");
}
