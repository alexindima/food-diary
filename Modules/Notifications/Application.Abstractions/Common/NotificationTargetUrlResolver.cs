using System.Globalization;
using FoodDiary.Modules.Notifications.Contracts.Common;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Common;

public static class NotificationTargetUrlResolver {
    public static string? Resolve(string notificationType, string? referenceId = null) {
        return notificationType switch {
            NotificationTypes.TestNotification => "/profile",
            NotificationTypes.PasswordSetupSuggested => "/profile?intent=set-password",
            NotificationTypes.FastingCheckInReminder when FastingCheckInTarget.Parse(referenceId) is { } reminderSession =>
                $"/fasting?intent=check-in&sessionId={reminderSession.OccurrenceId:D}",
            NotificationTypes.FastingCheckInReminder => "/fasting",
            NotificationTypes.FastingCompleted when FastingCompletionTarget.Parse(referenceId) is { } completion =>
                $"/fasting?intent=session-complete&sessionId={completion.OccurrenceId:D}",
            NotificationTypes.FastingCompleted => "/fasting?intent=session-complete",
            NotificationTypes.NewComment when !string.IsNullOrWhiteSpace(referenceId) => ResolveRecipeCommentUrl(referenceId),
            NotificationTypes.FastingWindowStarted => "/fasting?intent=fasting-window",
            NotificationTypes.EatingWindowStarted => "/fasting?intent=eating-window",
            NotificationTypes.NewRecommendation when !string.IsNullOrWhiteSpace(referenceId) =>
                $"/recommendations?recommendationId={referenceId}",
            NotificationTypes.NewRecommendation => "/recommendations",
            NotificationTypes.NewRecommendationComment when !string.IsNullOrWhiteSpace(referenceId) =>
                $"/recommendations?recommendationId={referenceId}",
            NotificationTypes.NewRecommendationComment => "/recommendations",
            NotificationTypes.NewRecommendationCommentForDietologist when !string.IsNullOrWhiteSpace(referenceId) =>
                ResolveDietologistRecommendationCommentUrl(referenceId),
            NotificationTypes.ClientTaskDueSoon when ClientTaskReminderTarget.Parse(referenceId) is { } task =>
                $"/recommendations?taskId={task.TaskId:D}",
            NotificationTypes.NewClientTask or NotificationTypes.ClientTaskCancelled when
                Guid.TryParseExact(referenceId, "D", out Guid taskId) && taskId != Guid.Empty =>
                $"/recommendations?taskId={taskId:D}",
            NotificationTypes.NewClientTask or NotificationTypes.ClientTaskCancelled or NotificationTypes.ClientTaskDueSoon =>
                "/recommendations",
            NotificationTypes.MealReminder when DateOnly.TryParseExact(
                referenceId, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out DateOnly day) =>
                string.Create(CultureInfo.InvariantCulture, $"/dashboard?intent=log-meal&date={day:yyyy-MM-dd}"),
            NotificationTypes.MealReminder => "/dashboard",
            NotificationTypes.WeightReminder => "/weight-history",
            NotificationTypes.WeeklyNutritionAnalysisReady when
                Guid.TryParseExact(referenceId, "D", out Guid reportId) && reportId != Guid.Empty =>
                $"/weekly-check-in?analysisId={reportId:D}",
            NotificationTypes.WeeklyGoalReminder when WeeklyGoalReminderTarget.Parse(referenceId) is { } reminder =>
                string.Create(CultureInfo.InvariantCulture, $"/weekly-check-in?weekStart={reminder.WeekStart:yyyy-MM-dd}"),
            NotificationTypes.WeeklyGoalReminder => "/weekly-check-in",
            NotificationTypes.ClientTaskChangedForDietologist when !string.IsNullOrWhiteSpace(referenceId) =>
                ResolveChangedTaskUrl(referenceId),
            NotificationTypes.DietologistInvitationReceived when !string.IsNullOrWhiteSpace(referenceId) =>
                $"/dietologist-invitations/{referenceId}",
            NotificationTypes.DietologistInvitationAccepted or NotificationTypes.DietologistInvitationDeclined =>
                "/profile?section=dietologist",
            _ => null,
        };
    }

    private static string? ResolveRecipeCommentUrl(string referenceId) {
        string[] parts = referenceId.Split('|', 2);
        if (!Guid.TryParseExact(parts[0], "D", out Guid recipeId) || recipeId == Guid.Empty) {
            return null;
        }
        string discussion = $"/explore/{recipeId:D}?section=comments";
        return parts.Length == 2 && Guid.TryParseExact(parts[1], "D", out Guid commentId) && commentId != Guid.Empty
            ? $"{discussion}&commentId={commentId:D}"
            : discussion;
    }

    private static string? ResolveChangedTaskUrl(string referenceId) {
        string[] parts = referenceId.Split('|', 2);
        if (!Guid.TryParseExact(parts[0], "D", out Guid clientId) || clientId == Guid.Empty) {
            return null;
        }
        // Older events identify the client only. Open their tasks without guessing which one changed.
        string tasks = $"/dietologist/clients/{clientId:D}?section=tasks";
        return parts.Length == 2 && Guid.TryParseExact(parts[1], "D", out Guid taskId) && taskId != Guid.Empty
            ? $"{tasks}&taskId={taskId:D}"
            : tasks;
    }

    private static string? ResolveDietologistRecommendationCommentUrl(string referenceId) {
        var target = RecommendationCommentTarget.ParseDietologistReference(referenceId);
        return target is not null
            ? $"/dietologist/clients/{target.ClientUserId}?recommendationId={target.RecommendationId}"
            : null;
    }
}
