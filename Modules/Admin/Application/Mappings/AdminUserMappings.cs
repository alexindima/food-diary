using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Mappings;

public static class AdminUserMappings {
    public static AdminUserModel ToAdminModel(this UserAdminReadModel user) =>
        new(
            user.Id,
            user.Email,
            user.HasPassword,
            user.Username,
            user.FirstName,
            user.LastName,
            user.BirthDate,
            user.Gender,
            user.WeightKg,
            user.DesiredWeightKg,
            user.DesiredWaistCm,
            user.HeightCm,
            user.ActivityLevel,
            user.DailyCalorieTarget,
            user.ProteinTarget,
            user.FatTarget,
            user.CarbTarget,
            user.FiberTarget,
            user.StepGoal,
            user.WaterGoal,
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
            user.ProfileImageAssetId,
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
            user.Roles,
            user.AiInputTokenLimit,
            user.AiOutputTokenLimit,
            user.AiConsentAcceptedAt,
            user.MustChangePassword,
            user.LastActiveAtUtc);

    internal static AdminUserModel ToAdminModelWithPremiumAccess(this UserAdminReadModel user,
        IReadOnlyDictionary<UserId, AdminUserPremiumAccessReadModel> snapshots, DateTime nowUtc) {
        AdminUserModel model = user.ToAdminModel();
        return snapshots.TryGetValue(new UserId(user.Id), out AdminUserPremiumAccessReadModel? snapshot)
            ? model with {
                PremiumAccess = AdminUserPremiumAccessModel.Evaluate(snapshot, user.IsActive && user.DeletedAt is null,
                    user.Roles.Contains(RoleNames.Premium, StringComparer.Ordinal), nowUtc),
            }
            : model;
    }
}
