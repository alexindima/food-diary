using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Models;

public sealed record UserNotificationProfileModel(
    UserId UserId,
    bool HasPassword,
    string? Language,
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
