using FoodDiary.Modules.Users.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Enums;
using FoodDiary.Modules.Users.Application.Mappings;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;

using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;

namespace FoodDiary.Modules.Users.Application.Common;

internal sealed class UserContextService(
    IUserLookupRepository userLookupRepository,
    IUserWriteRepository userWriteRepository) :
    IUserContextService, IUserProfileReadService, IUserMarketingConsentRecorder {
    public async Task<Result> RecordOptInAsync(UserId userId, string noticeVersion, DateTime recordedAtUtc, CancellationToken cancellationToken) {
        if (!string.Equals(noticeVersion, PrivacyNoticeVersions.Current, StringComparison.Ordinal)) {
            return Result.Failure(new Error("Privacy.InvalidNotice", "Review the current privacy notice before saving your choice.", ErrorKind.Validation));
        }
        Result<User> user = await GetAccessibleUserAsync(userId, cancellationToken);
        if (user.IsFailure) { return Result.Failure(user.Error); }
        // A delayed signup attribution request must never undo a later explicit
        // refusal. Existing choices can only be changed through the privacy UI.
        if (user.Value.MarketingConsentNoticeVersion is not null) {
            return user.Value.MarketingConsentAcceptedAtUtc is null
                ? Result.Failure(new Error("Privacy.MarketingConsentRequired", "Marketing consent was withdrawn.", ErrorKind.Forbidden))
                : Result.Success();
        }
        user.Value.RecordPrivacyConsent(PrivacyConsentPurpose.MarketingAttribution, granted: true, noticeVersion, recordedAtUtc);
        await userWriteRepository.UpdateAsync(user.Value, cancellationToken);
        return Result.Success();
    }

    public async Task<Result<User>> GetAccessibleUserAsync(UserId userId, CancellationToken cancellationToken) {
        User? user = await userLookupRepository.GetByIdAsync(userId, cancellationToken);
        Error? accessError = CurrentUserAccessPolicy.EnsureCanAccess(user);
        return accessError is not null
            ? Result.Failure<User>(accessError)
            : Result.Success(user!);
    }

    public async Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) {
        Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken);
        return userResult.IsFailure ? userResult.Error : null;
    }

    public Task UpdateUserAsync(User user, CancellationToken cancellationToken) =>
        userWriteRepository.UpdateAsync(user, cancellationToken);

    public async Task<Result<UserModel>> GetUserAsync(UserId userId, CancellationToken cancellationToken) {
        Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken);
        return userResult.IsFailure
            ? Result.Failure<UserModel>(userResult.Error)
            : Result.Success(userResult.Value.ToModel());
    }

    public async Task<Result<GoalsModel>> GetGoalsAsync(UserId userId, CancellationToken cancellationToken) {
        Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken);
        return userResult.IsFailure
            ? Result.Failure<GoalsModel>(userResult.Error)
            : Result.Success(userResult.Value.ToGoalsModel());
    }

    public async Task<Result<UserDesiredWeightModel>> GetDesiredWeightAsync(UserId userId, CancellationToken cancellationToken) {
        Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken);
        return userResult.IsFailure
            ? Result.Failure<UserDesiredWeightModel>(userResult.Error)
            : Result.Success(ToDesiredWeightModel(userResult.Value));
    }

    private static UserDesiredWeightModel ToDesiredWeightModel(User user) {
        WeightGoal? goal = user.WeightGoals.SingleOrDefault(
            item => item.Status == WeightGoalStatus.Active);
        return new UserDesiredWeightModel(user.DesiredWeightKg, goal?.StartWeightKg, goal?.StartedAtUtc, user.GoalsRevision);
    }

    public async Task<Result<IReadOnlyList<WeightGoalHistoryModel>>> GetWeightGoalHistoryAsync(
        UserId userId,
        CancellationToken cancellationToken) {
        Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken);
        if (userResult.IsFailure) {
            return Result.Failure<IReadOnlyList<WeightGoalHistoryModel>>(userResult.Error);
        }

        return Result.Success(ToWeightGoalHistory(userResult.Value));
    }

    public async Task<Result<UserDesiredWaistModel>> GetDesiredWaistAsync(UserId userId, CancellationToken cancellationToken) {
        Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken);
        return userResult.IsFailure
            ? Result.Failure<UserDesiredWaistModel>(userResult.Error)
            : Result.Success(ToDesiredWaistModel(userResult.Value));
    }

    private static UserDesiredWaistModel ToDesiredWaistModel(User user) {
        WaistGoal? goal = user.WaistGoals.SingleOrDefault(
            item => item.Status == WaistGoalStatus.Active);
        return new UserDesiredWaistModel(user.DesiredWaistCm, goal?.StartWaistCm, goal?.StartedAtUtc, user.GoalsRevision);
    }

    public async Task<Result<IReadOnlyList<WaistGoalHistoryModel>>> GetWaistGoalHistoryAsync(
        UserId userId,
        CancellationToken cancellationToken) {
        Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken);
        if (userResult.IsFailure) {
            return Result.Failure<IReadOnlyList<WaistGoalHistoryModel>>(userResult.Error);
        }

        return Result.Success(ToWaistGoalHistory(userResult.Value));
    }

    public async Task<Result<WeightHistoryProfileModel>> GetWeightHistoryProfileAsync(
        UserId userId,
        CancellationToken cancellationToken) {
        Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken);
        if (userResult.IsFailure) {
            return Result.Failure<WeightHistoryProfileModel>(userResult.Error);
        }

        User user = userResult.Value;
        return Result.Success(new WeightHistoryProfileModel(
            user.HeightCm,
            ToDesiredWeightModel(user),
            ToWeightGoalHistory(user)));
    }

    public async Task<Result<WaistHistoryProfileModel>> GetWaistHistoryProfileAsync(
        UserId userId,
        CancellationToken cancellationToken) {
        Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken);
        if (userResult.IsFailure) {
            return Result.Failure<WaistHistoryProfileModel>(userResult.Error);
        }

        User user = userResult.Value;
        return Result.Success(new WaistHistoryProfileModel(
            user.HeightCm,
            ToDesiredWaistModel(user),
            ToWaistGoalHistory(user)));
    }

    private static IReadOnlyList<WeightGoalHistoryModel> ToWeightGoalHistory(User user) =>
        [.. user.WeightGoals
            .OrderByDescending(static goal => goal.StartedAtUtc)
            .Select(static goal => new WeightGoalHistoryModel(
                goal.Id.Value,
                goal.TargetWeightKg,
                goal.StartWeightKg,
                goal.EndWeightKg,
                goal.StartedAtUtc,
                goal.EndedAtUtc,
                goal.Status.ToString()))];

    private static IReadOnlyList<WaistGoalHistoryModel> ToWaistGoalHistory(User user) =>
        [.. user.WaistGoals
            .OrderByDescending(static goal => goal.StartedAtUtc)
            .Select(static goal => new WaistGoalHistoryModel(
                goal.Id.Value,
                goal.TargetWaistCm,
                goal.StartWaistCm,
                goal.EndWaistCm,
                goal.StartedAtUtc,
                goal.EndedAtUtc,
                goal.Status.ToString()))];

    public async Task<Result<UserNotificationPreferencesModel>> GetNotificationPreferencesAsync(UserId userId, CancellationToken cancellationToken) {
        Result<User> userResult = await GetAccessibleUserAsync(userId, cancellationToken);
        if (userResult.IsFailure) {
            return Result.Failure<UserNotificationPreferencesModel>(userResult.Error);
        }

        User user = userResult.Value;
        return Result.Success(new UserNotificationPreferencesModel(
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
            user.Preferences.WeeklyAnalysisPushEnabled));
    }
}
