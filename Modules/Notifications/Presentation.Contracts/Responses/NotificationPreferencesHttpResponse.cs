namespace FoodDiary.Modules.Notifications.Presentation.Contracts.Responses;

public sealed record NotificationPreferencesHttpResponse(
    bool PushNotificationsEnabled,
    bool FastingPushNotificationsEnabled,
    bool SocialPushNotificationsEnabled,
    int FastingCheckInReminderHours,
    int FastingCheckInFollowUpReminderHours,
    bool MealReminderEnabled = false,
    int MealReminderMinuteOfDay = 1200,
    bool WeightReminderEnabled = false,
    int WeightReminderMinuteOfDay = 540,
    int WeightReminderIsoDayOfWeek = 7,
    bool WeeklyAnalysisPushEnabled = false);
