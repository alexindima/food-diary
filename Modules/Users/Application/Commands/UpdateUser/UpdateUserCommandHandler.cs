using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Application.Mappings;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Application.Common;

using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using System.Text.Json;

namespace FoodDiary.Modules.Users.Application.Commands.UpdateUser;

public sealed class UpdateUserCommandHandler(
    IBodyGoalLock goalLock,
    IUserContextService userContextService,
    IUserProfileImageService profileImageService,
    IUserCalendarAchievementEvaluationRequest evaluations,
    IUserCurrentWeightProvider currentWeightProvider,
    TimeProvider? timeProvider = null)
    : ICommandHandler<UpdateUserCommand, Result<UserModel>> {
    private sealed record UpdateUserValues(
        User User,
        UserId UserId,
        ActivityLevel? ActivityLevel,
        string? Language,
        string? Theme,
        string? UiStyle,
        string? Gender,
        ImageAssetId? ProfileImageAssetId,
        string? ProfileImage,
        string? DashboardLayoutJson);

    private sealed record ParsedUserPreferences(
        ActivityLevel? ActivityLevel,
        string? Language,
        string? Theme,
        string? UiStyle,
        string? Gender);

    private sealed record ProfileImageValues(
        ImageAssetId? AssetId,
        string? Image);

    public async Task<Result<UserModel>> Handle(UpdateUserCommand command, CancellationToken cancellationToken) {
        Result<UpdateUserValues> valuesResult = await PrepareUpdateValuesAsync(command, cancellationToken);
        if (valuesResult.IsFailure) {
            return Result.Failure<UserModel>(valuesResult.Error);
        }

        UpdateUserValues values = valuesResult.Value;
        ImageAssetId? oldAssetId = values.User.ProfileImageAssetId;
        bool wasActive = values.User.IsActive;
        string previousZone = values.User.TimeZoneId ?? "UTC";
        ApplyUpdates(values.User, command, values);
        if (command.WeightKg.HasValue && values.User.DesiredWeightKg.HasValue) {
            await WeightGoalTarget.ApplyAsync(values.User, values.User.DesiredWeightKg, currentWeightProvider,
                timeProvider ?? TimeProvider.System, cancellationToken);
        }

        await userContextService.UpdateUserAsync(values.User, cancellationToken);
        if (values.User.IsActive && (!wasActive || !string.Equals(previousZone, values.User.TimeZoneId ?? "UTC", StringComparison.Ordinal))) {
            await evaluations.EnqueueAsync(values.UserId, cancellationToken);
        }
        await CleanupOldProfileImageAssetAsync(oldAssetId, values.User.ProfileImageAssetId, cancellationToken);

        return Result.Success(values.User.ToModel());
    }

    private async Task<Result<UpdateUserValues>> PrepareUpdateValuesAsync(
        UpdateUserCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            command.WeightKg.HasValue || command.HydrationGoal.HasValue || command.HydrationGoalSpecified
                ? new BodyGoalAccess(goalLock, userContextService) : userContextService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<UpdateUserValues>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        Result<User> userResult = await userContextService.GetAccessibleUserAsync(userId, cancellationToken);
        if (userResult.IsFailure) {
            return Result.Failure<UpdateUserValues>(userResult.Error);
        }

        User currentUser = userResult.Value;
        if ((command.HydrationGoal.HasValue || command.HydrationGoalSpecified) &&
            !string.Equals(currentUser.GoalsRevision, command.ExpectedGoalsRevision, StringComparison.Ordinal)) {
            return Result.Failure<UpdateUserValues>(UserErrors.GoalsChanged);
        }

        Result<ParsedUserPreferences> preferencesResult = ParsePreferences(command);
        if (preferencesResult.IsFailure) {
            return Result.Failure<UpdateUserValues>(preferencesResult.Error);
        }

        Result<ProfileImageValues> profileImageResult = await ResolveProfileImageAsync(command, userId, cancellationToken);
        if (profileImageResult.IsFailure) {
            return Result.Failure<UpdateUserValues>(profileImageResult.Error);
        }

        string? dashboardLayoutJson = command.DashboardLayout is null
            ? null
            : JsonSerializer.Serialize(command.DashboardLayout with {
                SetupHintDismissed = command.DashboardLayout.SetupHintDismissed
                    ?? currentUser.ToModel().DashboardLayout?.SetupHintDismissed,
            });

        ParsedUserPreferences preferences = preferencesResult.Value;
        return Result.Success(new UpdateUserValues(
            currentUser,
            userId,
            preferences.ActivityLevel,
            preferences.Language,
            preferences.Theme,
            preferences.UiStyle,
            preferences.Gender,
            profileImageResult.Value.AssetId,
            profileImageResult.Value.Image,
            dashboardLayoutJson));
    }

    private static Result<ParsedUserPreferences> ParsePreferences(UpdateUserCommand command) {
        if (!UserTimeZoneInput.IsValid(command.TimeZoneId)) {
            return Result.Failure<ParsedUserPreferences>(new Error("Validation.Invalid", "TimeZoneId must be a valid IANA time zone or UTC.", ErrorKind.Validation));
        }
        if ((command.MeasurementSystemSpecified || command.MeasurementSystem is not null) && !User.IsValidMeasurementSystem(command.MeasurementSystem)) {
            return Result.Failure<ParsedUserPreferences>(new Error("Validation.Invalid", "MeasurementSystem must be metric or imperial.", ErrorKind.Validation));
        }
        Result<ActivityLevel?> activityLevelResult = UserInputParser.ParseOptionalEnum<ActivityLevel>(
            command.ActivityLevel,
            nameof(UpdateUserCommand.ActivityLevel),
            "Invalid activity level value.");
        if (activityLevelResult.IsFailure) {
            return Result.Failure<ParsedUserPreferences>(activityLevelResult.Error);
        }

        Result<string?> languageResult = UserPreferenceCodeParser.ParseOptionalLanguage(
            command.Language,
            nameof(UpdateUserCommand.Language),
            "Invalid language value.");
        if (languageResult.IsFailure) {
            return Result.Failure<ParsedUserPreferences>(languageResult.Error);
        }

        Result<UserAppearancePreferences> appearancePreferencesResult = UserAppearancePreferencesParser.ParseOptional(
            command.Theme,
            command.UiStyle);
        if (appearancePreferencesResult.IsFailure) {
            return Result.Failure<ParsedUserPreferences>(appearancePreferencesResult.Error);
        }

        Result<string?> genderResult = UserPreferenceCodeParser.ParseOptionalGender(
            command.Gender,
            nameof(UpdateUserCommand.Gender),
            "Invalid gender value.");
        if (genderResult.IsFailure) {
            return Result.Failure<ParsedUserPreferences>(genderResult.Error);
        }

        return Result.Success(new ParsedUserPreferences(
            activityLevelResult.Value,
            languageResult.Value,
            appearancePreferencesResult.Value.Theme,
            appearancePreferencesResult.Value.UiStyle,
            genderResult.Value));
    }

    private async Task<Result<ProfileImageValues>> ResolveProfileImageAsync(
        UpdateUserCommand command,
        UserId userId,
        CancellationToken cancellationToken) {
        Result<ImageAssetId?> profileImageAssetIdResult = UserInputParser.ParseOptionalImageAssetId(command.ProfileImageAssetId, nameof(command.ProfileImageAssetId));
        if (profileImageAssetIdResult.IsFailure) {
            return Result.Failure<ProfileImageValues>(profileImageAssetIdResult.Error);
        }

        ImageAssetId? newAssetId = profileImageAssetIdResult.Value;
        Result<string?> profileImageAssetResult = await profileImageService.ResolveOptionalUrlAsync(
            newAssetId,
            userId,
            cancellationToken);
        if (profileImageAssetResult.IsFailure) {
            return Result.Failure<ProfileImageValues>(profileImageAssetResult.Error);
        }

        return Result.Success(new ProfileImageValues(
            newAssetId,
            profileImageAssetResult.Value ?? Normalize(command.ProfileImage)));
    }

    private static void ApplyUpdates(User user, UpdateUserCommand command, UpdateUserValues values) {
        FieldChange<ProfileBirthDate> birthDateChange = FieldChanges.Unchanged<ProfileBirthDate>();
        if (command.BirthDate is { } birthDate) {
            birthDateChange = FieldChanges.Set(ProfileBirthDate.FromEncodedDateTime(birthDate));
        } else if (command.BirthDateSpecified) {
            birthDateChange = FieldChanges.Clear<ProfileBirthDate>();
        }
        FieldChange<ProfileHeightCm> heightChange = FieldChanges.Unchanged<ProfileHeightCm>();
        if (command.HeightCm is { } height) {
            heightChange = FieldChanges.Set(ProfileHeightCm.Create(height));
        } else if (command.HeightCmSpecified) {
            heightChange = FieldChanges.Clear<ProfileHeightCm>();
        }
        if (command.TimeZoneId is not null) {
            user.SetTimeZone(command.TimeZoneId);
        }
        user.UpdatePersonalInfoChanges(new UserPersonalInfoChanges(
            FirstName: command.FirstName?.Trim(),
            LastName: command.LastName?.Trim(),
            BirthDate: birthDateChange,
            Gender: values.Gender,
            WeightKg: command.WeightKg is { } weight ? ProfileWeightKg.Create(weight) : null,
            HeightCm: heightChange));
        user.UpdateActivity(new UserActivityUpdate(
            ActivityLevel: values.ActivityLevel,
            StepGoal: command.StepGoal,
            HydrationGoal: command.HydrationGoal,
            HydrationGoalSpecified: command.HydrationGoalSpecified));
        user.UpdatePreferences(new UserPreferenceUpdate(
            ReminderDelays: default,
            DashboardLayoutJson: values.DashboardLayoutJson,
            Language: values.Language,
            Theme: values.Theme,
            UiStyle: values.UiStyle,
            PushNotificationsEnabled: command.PushNotificationsEnabled,
            FastingPushNotificationsEnabled: command.FastingPushNotificationsEnabled,
            SocialPushNotificationsEnabled: command.SocialPushNotificationsEnabled,
            MeasurementSystem: command.MeasurementSystem));
        user.UpdateProfileMedia(new UserProfileMediaUpdate(
            ProfileImage: values.ProfileImage,
            ProfileImageAssetId: values.ProfileImageAssetId,
            ProfileImageSpecified: command.ProfileImageSpecified));

        if (command.IsActive.HasValue) {
            if (command.IsActive.Value) {
                user.Activate();
            } else {
                user.Deactivate();
            }
        }
    }

    private async Task CleanupOldProfileImageAssetAsync(
        ImageAssetId? oldAssetId,
        ImageAssetId? newAssetId,
        CancellationToken cancellationToken) {
        if (oldAssetId.HasValue && (!newAssetId.HasValue || oldAssetId.Value.Value != newAssetId.Value.Value)) {
            await profileImageService.DeleteIfUnusedAsync(oldAssetId.Value, cancellationToken);
        }
    }

    private static string? Normalize(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();

}
