namespace FoodDiary.Modules.Notifications.Presentation.Requests;

public sealed record UpdateNotificationPreferencesHttpRequest(
    bool? PushNotificationsEnabled,
    bool? FastingPushNotificationsEnabled,
    bool? SocialPushNotificationsEnabled,
    int? FastingCheckInReminderHours,
    int? FastingCheckInFollowUpReminderHours,
    bool? MealReminderEnabled = null,
    int? MealReminderMinuteOfDay = null,
    bool? WeightReminderEnabled = null,
    int? WeightReminderMinuteOfDay = null,
    int? WeightReminderIsoDayOfWeek = null,
    bool? WeeklyAnalysisPushEnabled = null);
