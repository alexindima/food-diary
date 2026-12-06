using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Admin.Presentation.Responses;

public sealed record AdminUserHttpResponse(
    Guid Id,
    string? Email,
    bool HasPassword,
    string? Username,
    string? FirstName,
    string? LastName,
    DateTime? BirthDate,
    string? Gender,
    double? WeightKg,
    double? DesiredWeightKg,
    double? DesiredWaistCm,
    double? HeightCm,
    string ActivityLevel,
    double? DailyCalorieTarget,
    double? ProteinTarget,
    double? FatTarget,
    double? CarbTarget,
    double? FiberTarget,
    int? StepGoal,
    double? WaterGoal,
    double? HydrationGoal,
    bool CalorieCyclingEnabled,
    double? MondayCalories,
    double? TuesdayCalories,
    double? WednesdayCalories,
    double? ThursdayCalories,
    double? FridayCalories,
    double? SaturdayCalories,
    double? SundayCalories,
    string? ProfileImage,
    Guid? ProfileImageAssetId,
    string? DashboardLayoutJson,
    string? Language,
    string? Theme,
    string? UiStyle,
    bool PushNotificationsEnabled,
    bool FastingPushNotificationsEnabled,
    bool SocialPushNotificationsEnabled,
    int FastingCheckInReminderHours,
    int FastingCheckInFollowUpReminderHours,
    long? TelegramUserId,
    bool IsActive,
    bool IsEmailConfirmed,
    DateTime CreatedOnUtc,
    DateTime? DeletedAt,
    DateTime? LastLoginAtUtc,
    string[] Roles,
    long AiInputTokenLimit,
    long AiOutputTokenLimit,
    DateTime? AiConsentAcceptedAt,
    bool MustChangePassword,
    DateTime? LastActiveAtUtc = null) {
    public double? LatestWeightKg { get; init; }
    public DateTime? LatestWeightDate { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public AdminUserDiaryActivityHttpResponse? DiaryActivity { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public AdminUserPremiumAccessHttpResponse? PremiumAccess { get; init; }
}
