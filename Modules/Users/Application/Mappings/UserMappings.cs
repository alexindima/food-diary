using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using System.Text.Json;

namespace FoodDiary.Modules.Users.Application.Mappings;

public static class UserMappings {
    public static UserAdminReadModel ToAdminReadModel(this User user) =>
        new(
            user.Id.Value,
            user.Email,
            user.HasPassword,
            user.FirstName,
            user.LastName,
            user.BirthDate,
            user.Gender,
            user.WeightKg,
            user.DesiredWeightKg,
            user.DesiredWaistCm,
            user.HeightCm,
            user.ActivityLevel?.ToString(),
            user.DailyCalorieTarget,
            user.ProteinTarget,
            user.FatTarget,
            user.CarbTarget,
            user.FiberTarget,
            user.StepGoal,
            user.HydrationGoal ?? user.WaterGoal,
            user.HydrationGoal,
            user.CalorieCyclingEnabled,
            user.MondayCalories,
            user.TuesdayCalories,
            user.WednesdayCalories,
            user.ThursdayCalories,
            user.FridayCalories,
            user.SaturdayCalories,
            user.SundayCalories,
            user.ProfileImage,
            user.ProfileImageAssetId?.Value,
            user.DashboardLayoutJson,
            user.Language,
            user.Theme,
            user.UiStyle,
            user.PushNotificationsEnabled,
            user.FastingPushNotificationsEnabled,
            user.SocialPushNotificationsEnabled,
            user.FastingCheckInReminderHours,
            user.FastingCheckInFollowUpReminderHours,
            user.TelegramUserId,
            user.IsActive,
            user.IsEmailConfirmed,
            user.CreatedOnUtc,
            user.DeletedAt,
            user.LastLoginAtUtc,
            [.. user.GetRoleNames()],
            user.AiInputTokenLimit,
            user.AiOutputTokenLimit,
            user.HasCurrentAiConsent() ? user.AiConsentAcceptedAt : null,
            user.MustChangePassword,
            user.Activity == null ? null : user.Activity.LastActiveAtUtc);

    public static UserModel ToModel(this User user) {
        const string defaultLanguage = "en";
        const string defaultTheme = "ocean";
        const string defaultUiStyle = "classic";
        DashboardLayoutModel? layout = null;
        if (!string.IsNullOrWhiteSpace(user.DashboardLayoutJson)) {
            try {
                layout = JsonSerializer.Deserialize<DashboardLayoutModel>(user.DashboardLayoutJson);
            } catch (JsonException) {
                layout = null;
            }
        }

        return new UserModel(
            user.Id.Value,
            user.Email,
            user.HasPassword,
            user.FirstName,
            user.LastName,
            user.BirthDate,
            user.Gender,
            user.WeightKg,
            user.DesiredWeightKg,
            user.DesiredWaistCm,
            user.HeightCm,
            user.ActivityLevel?.ToString(),
            user.DailyCalorieTarget,
            user.ProteinTarget,
            user.FatTarget,
            user.CarbTarget,
            user.FiberTarget,
            user.StepGoal,
            user.HydrationGoal ?? user.WaterGoal,
            user.HydrationGoal,
            user.Language ?? defaultLanguage,
            user.Theme ?? defaultTheme,
            user.UiStyle ?? defaultUiStyle,
            user.PushNotificationsEnabled,
            user.FastingPushNotificationsEnabled,
            user.SocialPushNotificationsEnabled,
            user.FastingCheckInReminderHours,
            user.FastingCheckInFollowUpReminderHours,
            user.ProfileImage,
            user.ProfileImageAssetId?.Value,
            layout,
            user.IsActive,
            user.IsEmailConfirmed,
            user.LastLoginAtUtc,
            user.HasCurrentAiConsent() ? user.AiConsentAcceptedAt : null,
            user.MustChangePassword,
            !string.IsNullOrWhiteSpace(user.GoogleIssuer) &&
            !string.IsNullOrWhiteSpace(user.GoogleSubject),
            user.SurfaceStyle,
            user.TelegramUserId.HasValue,
            user.TimeZoneId,
            user.GoalsRevision,
            user.MeasurementSystem
        );
    }

    public static GoalsModel ToGoalsModel(this User user) {
        return new GoalsModel(
            user.DailyCalorieTarget,
            user.ProteinTarget,
            user.FatTarget,
            user.CarbTarget,
            user.FiberTarget,
            user.HydrationGoal ?? user.WaterGoal,
            user.DesiredWeightKg,
            user.DesiredWaistCm,
            user.CalorieCyclingEnabled,
            user.MondayCalories,
            user.TuesdayCalories,
            user.WednesdayCalories,
            user.ThursdayCalories,
            user.FridayCalories,
            user.SaturdayCalories,
            user.SundayCalories,
            user.HydrationGoal,
            user.StepGoal,
            user.GoalsRevision,
            user.ScaleMacrosWithCalories
        );
    }
}
