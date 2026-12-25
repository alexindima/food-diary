using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Users.Application.Commands.UpdateUser;

public record UpdateUserCommand(
    Guid? UserId,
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
    DashboardLayoutModel? DashboardLayout,
    bool? IsActive,
    string? TimeZoneId = null,
    bool BirthDateSpecified = false,
    bool ProfileImageSpecified = false,
    bool HeightCmSpecified = false,
    string? ExpectedGoalsRevision = null,
    bool HydrationGoalSpecified = false,
    string? MeasurementSystem = null,
    bool MeasurementSystemSpecified = false
) : ICommand<Result<UserModel>>, IAtomicCommand, IUserRequest;
