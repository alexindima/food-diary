using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;

namespace FoodDiary.Modules.Users.Domain.ValueObjects;

public readonly record struct UserProfileState(
    string? FirstName,
    string? LastName,
    DateTime? BirthDate,
    string? Gender,
    double? WeightKg,
    double? HeightCm,
    ActivityLevel? ActivityLevel,
    string? ProfileImage,
    ImageAssetId? ProfileImageAssetId,
    string? DashboardLayoutJson,
    string? Language,
    string? Theme,
    string? UiStyle,
    bool PushNotificationsEnabled,
    bool FastingPushNotificationsEnabled,
    bool SocialPushNotificationsEnabled,
    int FastingCheckInReminderHours,
    int FastingCheckInFollowUpReminderHours,
    string SurfaceStyle = "normal",
    string MeasurementSystem = "metric") {
    public static UserProfileState CreateInitial() {
        return new UserProfileState(
            FirstName: null,
            LastName: null,
            BirthDate: null,
            Gender: null,
            WeightKg: null,
            HeightCm: null,
            ActivityLevel: null,
            ProfileImage: null,
            ProfileImageAssetId: null,
            DashboardLayoutJson: null,
            Language: null,
            Theme: ThemeCode.Default.Value,
            UiStyle: UiStyleCode.Default.Value,
            PushNotificationsEnabled: false,
            FastingPushNotificationsEnabled: true,
            SocialPushNotificationsEnabled: true,
            FastingCheckInReminderHours: 12,
            FastingCheckInFollowUpReminderHours: 20);
    }

    public UserPersonalProfileState PersonalInfo => new(
        FirstName,
        LastName,
        BirthDate,
        Gender,
        WeightKg,
        HeightCm,
        ActivityLevel);

    public UserProfileMediaState Media => new(ProfileImage, ProfileImageAssetId);

    public UserPreferenceState Preferences => new(
        DashboardLayoutJson,
        Language,
        Theme,
        UiStyle,
        PushNotificationsEnabled,
        FastingPushNotificationsEnabled,
        SocialPushNotificationsEnabled,
        FastingReminderSchedule.FromStoredHours(FastingCheckInReminderHours, FastingCheckInFollowUpReminderHours),
        SurfaceStyle,
        MeasurementSystem);
}
