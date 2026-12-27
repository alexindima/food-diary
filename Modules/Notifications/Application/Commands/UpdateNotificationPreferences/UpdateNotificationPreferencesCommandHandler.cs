using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Notifications.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Notifications.Application.Mappings;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Audit.Contracts.Common.Abstractions.Audit;
using System.Globalization;

namespace FoodDiary.Modules.Notifications.Application.Commands.UpdateNotificationPreferences;

public sealed class UpdateNotificationPreferencesCommandHandler(
    IUserNotificationProfileService userProfileService,
    IAuditLogger auditLogger,
    ICurrentUserAccessService notificationUserAccessService)
    : ICommandHandler<UpdateNotificationPreferencesCommand, Result<NotificationPreferencesModel>> {
    public async Task<Result<NotificationPreferencesModel>> Handle(
        UpdateNotificationPreferencesCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            notificationUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<NotificationPreferencesModel>(userIdResult);
        }

        var update = new UserNotificationPreferenceUpdate(
            PushNotificationsEnabled: command.PushNotificationsEnabled,
            FastingPushNotificationsEnabled: command.FastingPushNotificationsEnabled,
            SocialPushNotificationsEnabled: command.SocialPushNotificationsEnabled,
            ReminderDelays: new FastingReminderDelayUpdate(
                command.FastingCheckInReminderHours, command.FastingCheckInFollowUpReminderHours),
            PersonalReminders: new PersonalReminderUpdate(
                command.MealReminderEnabled,
                command.MealReminderMinuteOfDay,
                command.WeightReminderEnabled,
                command.WeightReminderMinuteOfDay,
                command.WeightReminderIsoDayOfWeek),
            WeeklyAnalysisPushEnabled: command.WeeklyAnalysisPushEnabled);

        Result<UserNotificationProfileModel> updateResult = await userProfileService
            .UpdatePreferencesAsync(userIdResult.Value, update, cancellationToken);
        if (updateResult.IsFailure) {
            return Result.Failure<NotificationPreferencesModel>(updateResult.Error);
        }

        UserNotificationProfileModel updated = updateResult.Value;
        NotificationPreferencesModel preferences = NotificationPreferenceMappings.ToModel(updated);
        auditLogger.Log(
            "notifications.preferences.updated",
            updated.UserId,
            "User",
            updated.UserId.Value.ToString(),
            string.Create(CultureInfo.InvariantCulture, $"push={preferences.PushNotificationsEnabled};fasting={preferences.FastingPushNotificationsEnabled};social={preferences.SocialPushNotificationsEnabled};fastingReminder={preferences.FastingCheckInReminderHours};fastingReminderFollowUp={preferences.FastingCheckInFollowUpReminderHours}"));

        return Result.Success(preferences);
    }
}
