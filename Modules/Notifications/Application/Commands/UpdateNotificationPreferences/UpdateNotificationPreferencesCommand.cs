using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Notifications.Application.Models;

namespace FoodDiary.Modules.Notifications.Application.Commands.UpdateNotificationPreferences;

public sealed record UpdateNotificationPreferencesCommand(
    Guid? UserId,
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
    bool? WeeklyAnalysisPushEnabled = null)
    : ICommand<Result<NotificationPreferencesModel>>, IUserRequest;
