using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Application.Services;

internal sealed class UserNotificationProfileService(
    IUserLookupRepository userLookupRepository,
    IUserWriteRepository userWriteRepository) : IUserNotificationProfileService {
    public async Task<Result<UserNotificationProfileModel>> UpdatePreferencesAsync(
        UserId userId,
        UserNotificationPreferenceUpdate update,
        CancellationToken cancellationToken = default) {
        User? user = await userLookupRepository.GetByIdAsync(userId, cancellationToken);
        Error? error = CurrentUserAccessPolicy.EnsureCanAccess(user);
        if (error is not null) {
            return Result.Failure<UserNotificationProfileModel>(error);
        }

        var schedule = FastingReminderSchedule.FromStoredHours(user!.FastingCheckInReminderHours, user.FastingCheckInFollowUpReminderHours);
        if (!schedule.PreservesOrder(update.ReminderDelays)) {
            return Result.Failure<UserNotificationProfileModel>(Errors.Validation.Invalid(
                nameof(UserNotificationProfileModel.FastingCheckInFollowUpReminderHours), FastingReminderSettings.InvalidOrderMessage));
        }

        user.UpdatePreferences(new UserPreferenceUpdate(
            ReminderDelays: update.ReminderDelays,
            PushNotificationsEnabled: update.PushNotificationsEnabled,
            FastingPushNotificationsEnabled: update.FastingPushNotificationsEnabled,
            SocialPushNotificationsEnabled: update.SocialPushNotificationsEnabled,
            PersonalReminders: update.PersonalReminders,
            WeeklyAnalysisPushEnabled: update.WeeklyAnalysisPushEnabled));
        await userWriteRepository.UpdateAsync(user, cancellationToken);
        return Result.Success(ToModel(user));
    }

    private static UserNotificationProfileModel ToModel(User user) =>
        new(
            user.Id,
            user.HasPassword,
            user.Language,
            user.PushNotificationsEnabled,
            user.FastingPushNotificationsEnabled,
            user.SocialPushNotificationsEnabled,
            user.FastingCheckInReminderHours,
            user.FastingCheckInFollowUpReminderHours,
            user.Preferences.MealReminderEnabled,
            user.Preferences.MealReminderMinuteOfDay,
            user.Preferences.WeightReminderEnabled,
            user.Preferences.WeightReminderMinuteOfDay,
            user.Preferences.WeightReminderIsoDayOfWeek,
            user.Preferences.WeeklyAnalysisPushEnabled);
}
