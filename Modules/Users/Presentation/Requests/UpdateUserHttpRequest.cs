using System.Text.Json.Serialization;
using FoodDiary.Modules.Users.Presentation.Contracts.Models;

namespace FoodDiary.Modules.Users.Presentation.Requests;

public sealed record UpdateUserHttpRequest(
    string? Username,
    string? FirstName,
    string? LastName,
    DateTime? BirthDate,
    string? Gender,
    double? WeightKg,
    double? HeightCm,
    string? ActivityLevel,
    int? StepGoal,
    double? HydrationGoal,
    string? Language,
    string? Theme,
    string? UiStyle,
    bool? PushNotificationsEnabled,
    bool? FastingPushNotificationsEnabled,
    bool? SocialPushNotificationsEnabled,
    string? ProfileImage,
    Guid? ProfileImageAssetId,
    DashboardLayoutHttpModel? DashboardLayout,
    bool? IsActive,
    string? TimeZoneId = null,
    string? ExpectedGoalsRevision = null) {
    [JsonConstructor]
    public UpdateUserHttpRequest() : this(
        Username: null,
        FirstName: null,
        LastName: null,
        BirthDate: null,
        Gender: null,
        WeightKg: null,
        HeightCm: null,
        ActivityLevel: null,
        StepGoal: null,
        HydrationGoal: null,
        Language: null,
        Theme: null,
        UiStyle: null,
        PushNotificationsEnabled: null,
        FastingPushNotificationsEnabled: null,
        SocialPushNotificationsEnabled: null,
        ProfileImage: null,
        ProfileImageAssetId: null,
        DashboardLayout: null,
        IsActive: null) {
    }

    /// <summary>Omit to preserve the current date, or send null to clear it.</summary>
    public DateTime? BirthDate {
        get;
        init {
            field = value;
            BirthDateSpecified = true;
        }
    } = BirthDate;

    [JsonIgnore]
    public bool BirthDateSpecified { get; private init; } = BirthDate.HasValue;

    public double? HydrationGoal {
        get;
        init {
            field = value;
            HydrationGoalSpecified = true;
        }
    } = HydrationGoal;

    [JsonIgnore]
    public bool HydrationGoalSpecified { get; private init; } = HydrationGoal.HasValue;

    public double? HeightCm {
        get;
        init {
            field = value;
            HeightCmSpecified = true;
        }
    } = HeightCm;

    [JsonIgnore]
    public bool HeightCmSpecified { get; private init; } = HeightCm.HasValue;

    /// <summary>Omit both image fields to preserve the avatar, or send null to clear it.</summary>
    public string? ProfileImage {
        get;
        init {
            field = value;
            ProfileImageSpecified = true;
        }
    } = ProfileImage;

    public Guid? ProfileImageAssetId {
        get;
        init {
            field = value;
            ProfileImageSpecified = true;
        }
    } = ProfileImageAssetId;

    [JsonIgnore]
    public bool ProfileImageSpecified { get; private init; } = ProfileImage is not null || ProfileImageAssetId.HasValue;
}
