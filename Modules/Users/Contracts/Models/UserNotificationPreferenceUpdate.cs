using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;

namespace FoodDiary.Modules.Users.Contracts.Models;

public sealed record UserNotificationPreferenceUpdate(
    bool? PushNotificationsEnabled = null,
    bool? FastingPushNotificationsEnabled = null,
    bool? SocialPushNotificationsEnabled = null,
    FastingReminderDelayUpdate ReminderDelays = default,
    PersonalReminderUpdate PersonalReminders = default,
    bool? WeeklyAnalysisPushEnabled = null);
