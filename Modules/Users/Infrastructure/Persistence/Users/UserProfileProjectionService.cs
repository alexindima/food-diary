using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.ValueObjects;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using System.Linq.Expressions;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Users.Infrastructure.Persistence.Users;

public sealed partial class UserProfileProjectionService(DbSet<User> users, Func<CancellationToken, Task>? synchronizeTransactionAsync = null, TimeProvider? timeProvider = null,
    IReadSnapshotExecutor? snapshots = null) :
    ICurrentUserAccessService, IUserLocalDayReader, IUserAiProfileReadService, IUserDashboardProfileReadService,
    IUserCalendarProfileReadService, IUserDiaryGoalsReadService, IUserLanguageReadService, IUserClientGoalsReadService,
    IUserDailyGoalsReadService, IUserDietologistProfileReadService, IUserGamificationProfileReadService,
    IUserHydrationProfileReadService, IUserTdeeProfileReadService, IUserWeeklyCheckInProfileReadService,
    IUserNotificationProfileReadService, IUserBillingProfileReadModelRepository {
    private (Guid SnapshotId, UserId UserId)? _dashboardAccess;

    private IQueryable<User> AccessibleUsers => users.AsNoTracking()
        .Where(user => user.IsActive && user.DeletedAt == null);

    public async Task<UserBillingProfileModel?> GetBillingProfileIncludingDeletedAsync(
        UserId userId, CancellationToken cancellationToken = default) {
        DateTime now = (timeProvider ?? TimeProvider.System).GetUtcNow().UtcDateTime;
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        return await users.AsNoTracking().Where(user => user.Id == userId)
            .Select(user => new UserBillingProfileModel(user.Id, user.Email, user.IsActive,
                user.DeletedAt != null, user.UserRoles.Any(role => role.Role.Name == RoleNames.Premium) &&
                    (user.PremiumAccessEndsAtUtc == null || user.PremiumAccessEndsAtUtc > now),
                user.PremiumTrialStartedAtUtc, user.PremiumTrialEndsAtUtc, user.IsEmailConfirmed,
                user.Preferences.Language, user.Preferences.TimeZoneId, user.TelegramUserId, user.ManualPremiumEndsAtUtc,
                user.PremiumTrialRestrictedByTelegram, user.TelegramLinkVerifiedForRecovery, user.PremiumAccessEndsAtUtc))
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<DateOnly> GetCurrentDayAsync(UserId userId, CancellationToken cancellationToken = default) {
        TimeZoneInfo zone = await GetTimeZoneAsync(userId, cancellationToken);
        return LocalCalendar.DateAt((timeProvider ?? TimeProvider.System).GetUtcNow().UtcDateTime, zone);
    }

    public async Task<TimeZoneInfo> GetTimeZoneAsync(UserId userId, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        string? timeZoneId = await users.AsNoTracking()
            .Where(user => user.Id == userId)
            .Select(user => user.Preferences.TimeZoneId)
            .FirstOrDefaultAsync(cancellationToken);
        return UserCalendar.ResolveTimeZone(timeZoneId);
    }

    public async Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        // The active-account predicate already held for this dashboard profile in the same read-only snapshot.
        if (snapshots?.CurrentSnapshotId is { } snapshotId && _dashboardAccess == (snapshotId, userId)) {
            cancellationToken.ThrowIfCancellationRequested();
            return null;
        }
        return await AccessibleUsers.AsNoTracking().AnyAsync(user => user.Id == userId, cancellationToken)
            ? null : AuthenticationErrors.InvalidToken;
    }

    public async Task<Result<UserNotificationProfileModel>> GetAsync(UserId userId, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        return await ReadAsync(userId, user => new UserNotificationProfileModel(
            user.Id, user.HasPassword, user.Preferences.Language,
            user.Preferences.PushNotificationsEnabled, user.Preferences.FastingPushNotificationsEnabled,
            user.Preferences.SocialPushNotificationsEnabled, user.Preferences.FastingCheckInReminderHours,
            user.Preferences.FastingCheckInFollowUpReminderHours,
            user.Preferences.MealReminderEnabled,
            user.Preferences.MealReminderMinuteOfDay,
            user.Preferences.WeightReminderEnabled,
            user.Preferences.WeightReminderMinuteOfDay,
            user.Preferences.WeightReminderIsoDayOfWeek,
            user.Preferences.WeeklyAnalysisPushEnabled), cancellationToken);
    }

    public async Task<Result<UserAiProfileModel>> GetAiProfileAsync(UserId userId, CancellationToken cancellationToken = default) {
        DateTime now = (timeProvider ?? TimeProvider.System).GetUtcNow().UtcDateTime;
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        return await ReadAsync(userId, user => new UserAiProfileModel(user.Id, user.Preferences.Language,
            user.AiInputTokenLimit, user.AiOutputTokenLimit, user.AiConsentAcceptedAt != null &&
                (user.AiConsentNoticeVersion == PrivacyNoticeVersions.Current
                 || (PrivacyNoticeVersions.Current == PrivacyNoticeVersions.LegacyCompatibleAiNotice &&
                     (user.AiConsentNoticeVersion == null || user.AiConsentNoticeVersion == PrivacyNoticeVersions.LegacyUnversioned))),
            user.ManualPremiumEndsAtUtc > now || (user.UserRoles.Any(role => role.Role.Name == RoleNames.Premium) &&
                (user.PremiumAccessEndsAtUtc == null || user.PremiumAccessEndsAtUtc > now)),
            user.PremiumTrialStartedAtUtc, user.PremiumTrialEndsAtUtc), cancellationToken);
    }

    public async Task<Result<LanguageCode>> GetPreferredLanguageAsync(UserId userId, CancellationToken cancellationToken) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        var profile = await ReadAsync(userId, user => new { user.Preferences.Language }, cancellationToken);
        return profile.IsFailure
            ? Result.Failure<LanguageCode>(profile.Error)
            : Result.Success(LanguageCode.FromPreferred(profile.Value.Language));
    }

    public async Task<Result<UserCalendarProfileModel>> GetCalendarProfileAsync(
        UserId userId, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        // Consumers distinguish an invalid stored zone from a missing one.
        return await ReadAsync(userId, user => new UserCalendarProfileModel(user.Id.Value, user.Preferences.TimeZoneId), cancellationToken);
    }

    public async Task<Result<UserDiaryGoalsModel>> GetDiaryGoalsAsync(
        UserId userId, DateOnly from, DateOnly to, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        if (!IsValidGoalRange(from, to) && !await AccessibleUsers.AsNoTracking().AnyAsync(user => user.Id == userId, cancellationToken)) {
            return Result.Failure<UserDiaryGoalsModel>(AuthenticationErrors.InvalidToken);
        }
        IQueryable<UserGoalRevision> revisions = GetGoalHistoryQuery(userId, from, to);
        var row = await AccessibleUsers.AsNoTracking().Where(user => user.Id == userId)
            .Select(user => new {
                EffectiveWaterGoal = user.NutritionProfile.HydrationGoal ?? user.NutritionProfile.WaterGoal,
                Current = new UserCalorieSchedule(user.NutritionProfile.DailyCalorieTarget, user.NutritionProfile.CalorieCyclingEnabled,
                    user.NutritionProfile.MondayCalories, user.NutritionProfile.TuesdayCalories, user.NutritionProfile.WednesdayCalories,
                    user.NutritionProfile.ThursdayCalories, user.NutritionProfile.FridayCalories, user.NutritionProfile.SaturdayCalories,
                    user.NutritionProfile.SundayCalories),
                Revisions = revisions.AsNoTracking().Select(revision => new {
                    revision.Revision,
                    revision.EffectiveFrom,
                    Schedule = new UserCalorieSchedule(revision.DailyCalorieTarget, revision.CalorieCyclingEnabled,
                        revision.MondayCalories, revision.TuesdayCalories, revision.WednesdayCalories, revision.ThursdayCalories,
                        revision.FridayCalories, revision.SaturdayCalories, revision.SundayCalories),
                }).ToList(),
            })
            .AsSingleQuery()
            .FirstOrDefaultAsync(cancellationToken);
        if (row is null) {
            return Result.Failure<UserDiaryGoalsModel>(AuthenticationErrors.InvalidToken);
        }

        // Keep history selection in the owner without reading unrelated macro targets.
        var timeline = new UserGoalTimeline([.. row.Revisions.Select(revision =>
            new UserGoalVersion(revision.Revision, revision.EffectiveFrom, new UserDailyGoals(revision.Schedule,
                ProteinTarget: null, FatTarget: null, CarbTarget: null, FiberTarget: null, WaterGoal: null, HydrationGoal: null, StepGoal: null)))]);
        var targets = new Dictionary<DateOnly, double?>();
        for (int offset = 0; offset <= to.DayNumber - from.DayNumber; offset++) {
            DateOnly date = from.AddDays(offset);
            UserCalorieSchedule schedule = timeline.GetGoalsForDate(date)?.CalorieSchedule ?? row.Current;
            targets.Add(date, schedule.GetTargetForDate(date.ToDateTime(TimeOnly.MinValue)));
        }
        return Result.Success(new UserDiaryGoalsModel(row.EffectiveWaterGoal, targets));
    }

    public async Task<Result<UserReportGoalsModel>> GetReportGoalsAsync(
        UserId userId, DateOnly from, DateOnly to, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        IQueryable<UserGoalRevision> revisions = GetGoalHistoryQuery(userId, from, to);
        var row = await AccessibleUsers.AsNoTracking().Where(user => user.Id == userId)
            .Select(user => new {
                Id = user.Id.Value,
                Current = new UserDailyGoals(
                    new UserCalorieSchedule(user.NutritionProfile.DailyCalorieTarget, user.NutritionProfile.CalorieCyclingEnabled,
                        user.NutritionProfile.MondayCalories, user.NutritionProfile.TuesdayCalories, user.NutritionProfile.WednesdayCalories,
                        user.NutritionProfile.ThursdayCalories, user.NutritionProfile.FridayCalories, user.NutritionProfile.SaturdayCalories,
                        user.NutritionProfile.SundayCalories),
                    user.NutritionProfile.ProteinTarget, user.NutritionProfile.FatTarget, user.NutritionProfile.CarbTarget,
                    user.NutritionProfile.FiberTarget, user.NutritionProfile.WaterGoal, user.NutritionProfile.HydrationGoal,
                    StepGoal: null, user.NutritionProfile.ScaleMacrosWithCalories),
                Revisions = revisions.AsNoTracking().ToList(),
            })
            .AsSingleQuery()
            .FirstOrDefaultAsync(cancellationToken);
        return row is null
            ? Result.Failure<UserReportGoalsModel>(AuthenticationErrors.InvalidToken)
            : Result.Success(new UserReportGoalsModel(row.Id, row.Current, ToGoalTimeline(row.Revisions)));
    }

    public async Task<Result<UserDashboardProfileModel>> GetDashboardProfileAsync(UserId userId, CancellationToken cancellationToken = default,
        DateOnly? goalsFrom = null, DateOnly? goalsTo = null) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        Expression<Func<User, UserDashboardProfileModel>> projection = user => new UserDashboardProfileModel(user.Id.Value,
            user.Preferences.DashboardLayoutJson, user.NutritionProfile.DesiredWeightKg, user.NutritionProfile.DesiredWaistCm, user.NutritionProfile.HydrationGoal, user.NutritionProfile.WaterGoal,
            user.NutritionProfile.ProteinTarget, user.NutritionProfile.FatTarget, user.NutritionProfile.CarbTarget, user.NutritionProfile.FiberTarget,
            new UserCalorieSchedule(user.NutritionProfile.DailyCalorieTarget, user.NutritionProfile.CalorieCyclingEnabled,
                user.NutritionProfile.MondayCalories, user.NutritionProfile.TuesdayCalories, user.NutritionProfile.WednesdayCalories, user.NutritionProfile.ThursdayCalories,
                user.NutritionProfile.FridayCalories, user.NutritionProfile.SaturdayCalories, user.NutritionProfile.SundayCalories), user.Preferences.TimeZoneId,
            GoalHistory: null, ScaleMacrosWithCalories: user.NutritionProfile.ScaleMacrosWithCalories);
        DateOnly goalsEnd = goalsTo ?? goalsFrom ?? DateOnly.MinValue;
        if (goalsFrom is null || !IsValidGoalRange(goalsFrom.Value, goalsEnd)) {
            Result<UserDashboardProfileModel> result = await ReadAsync(userId, projection, cancellationToken);
            if (result.IsFailure || goalsFrom is null) {
                return RememberDashboardAccess(result);
            }
        }

        // Validate the range after preserving access-failure precedence above.
        IQueryable<UserGoalRevision> revisions = GetGoalHistoryQuery(userId, goalsFrom.Value, goalsEnd);
        // One collection join keeps the scalar profile and its bounded timeline in one SQL command.
        var row = await AccessibleUsers.AsNoTracking().Where(user => user.Id == userId).Select(projection)
            .Select(profile => new { Profile = profile, Revisions = revisions.AsNoTracking().ToList() })
            .AsSingleQuery()
            .FirstOrDefaultAsync(cancellationToken);
        return row is null
            ? Result.Failure<UserDashboardProfileModel>(AuthenticationErrors.InvalidToken)
            : RememberDashboardAccess(Result.Success(row.Profile with { GoalHistory = ToGoalTimeline(row.Revisions) }));
    }

    private Result<UserDashboardProfileModel> RememberDashboardAccess(Result<UserDashboardProfileModel> result) {
        if (result.IsSuccess && snapshots?.CurrentSnapshotId is { } snapshotId) {
            _dashboardAccess = (snapshotId, new UserId(result.Value.Id));
        }
        return result;
    }

    public async Task<Result<UserGamificationProfileModel>> GetGamificationProfileAsync(UserId userId, CancellationToken cancellationToken = default,
        DateOnly? goalsFrom = null, DateOnly? goalsTo = null) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        Result<UserGamificationProfileModel> result = await ReadAsync(userId, user => new UserGamificationProfileModel(new UserCalorieSchedule(
            user.NutritionProfile.DailyCalorieTarget, user.NutritionProfile.CalorieCyclingEnabled, user.NutritionProfile.MondayCalories, user.NutritionProfile.TuesdayCalories,
            user.NutritionProfile.WednesdayCalories, user.NutritionProfile.ThursdayCalories, user.NutritionProfile.FridayCalories, user.NutritionProfile.SaturdayCalories,
            user.NutritionProfile.SundayCalories), GoalHistory: null, TimeZoneId: user.Preferences.TimeZoneId), cancellationToken);
        if (result.IsFailure || goalsFrom is null) {
            return result;
        }
        UserGoalTimeline history = await ReadGoalHistoryAsync(userId, goalsFrom.Value, goalsTo ?? goalsFrom.Value, cancellationToken);
        return Result.Success(result.Value with { GoalHistory = history });
    }

    public async Task<Result<UserClientGoalsModel>> GetClientGoalsAsync(UserId userId, CancellationToken cancellationToken) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        return await ReadAsync(userId, user => new UserClientGoalsModel(
            user.NutritionProfile.DailyCalorieTarget, user.NutritionProfile.ProteinTarget,
            user.NutritionProfile.FatTarget, user.NutritionProfile.CarbTarget, user.NutritionProfile.FiberTarget,
            user.NutritionProfile.HydrationGoal ?? user.NutritionProfile.WaterGoal, user.NutritionProfile.HydrationGoal,
            user.NutritionProfile.DesiredWeightKg, user.NutritionProfile.DesiredWaistCm,
            user.NutritionProfile.StepGoal), cancellationToken);
    }

    public async Task<Result<UserDietologistProfileModel>> GetAccessibleProfileAsync(UserId userId, CancellationToken cancellationToken) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        UserDietologistProfileModel? profile = await FindByIdAsync(userId, cancellationToken);
        return profile is null ? Result.Failure<UserDietologistProfileModel>(AuthenticationErrors.InvalidToken) : Result.Success(profile);
    }

    public async Task<UserDietologistProfileModel?> FindByIdAsync(UserId userId, CancellationToken cancellationToken) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        return await DietologistProfiles(AccessibleUsers.AsNoTracking().Where(user => user.Id == userId)).FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<UserDietologistProfileModel?> FindByEmailAsync(string email, CancellationToken cancellationToken) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        return await DietologistProfiles(AccessibleUsers.AsNoTracking().Where(user => user.Email == email)).FirstOrDefaultAsync(cancellationToken);
    }

    private static IQueryable<UserDietologistProfileModel> DietologistProfiles(IQueryable<User> users) =>
        users.AsNoTracking().Select(user => new UserDietologistProfileModel(user.Id.Value, user.Email, user.FirstName,
            user.LastName, user.Preferences.Language, user.UserRoles.Any(role => role.Role.Name == RoleNames.Dietologist), user.IsEmailConfirmed));

    public async Task<Result<UserHydrationProfileModel>> GetHydrationProfileAsync(UserId userId, CancellationToken cancellationToken = default,
        DateOnly? date = null) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        Result<UserHydrationProfileModel> result = await ReadAsync(userId, user => new UserHydrationProfileModel(user.NutritionProfile.HydrationGoal ?? user.NutritionProfile.WaterGoal), cancellationToken);
        if (result.IsFailure || date is null) {
            return result;
        }
        UserGoalTimeline history = await ReadGoalHistoryAsync(userId, date.Value, date.Value, cancellationToken);
        return Result.Success(new UserHydrationProfileModel(history.GetGoalsForDate(date.Value)?.EffectiveWaterGoal));
    }

    public Task<Result<UserTdeeProfileModel>> GetTdeeProfileAsync(UserId userId, CancellationToken cancellationToken = default) =>
        GetTdeeProfileWithWeightAsync(userId, currentWeightKg: null, cancellationToken);

    public async Task<Result<UserTdeeProfileModel>> GetTdeeProfileWithWeightAsync(
        UserId userId, double? currentWeightKg, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        return await ReadAsync(userId, user => new UserTdeeProfileModel(
            User.CalculateBmrFromProfile(BmrCalculationInput.FromStoredProfile(currentWeightKg ?? user.NutritionProfile.WeightKg, user.NutritionProfile.HeightCm, user.NutritionProfile.BirthDate, user.NutritionProfile.Gender)),
            User.CalculateEstimatedTdee(User.CalculateBmrFromProfile(BmrCalculationInput.FromStoredProfile(currentWeightKg ?? user.NutritionProfile.WeightKg, user.NutritionProfile.HeightCm, user.NutritionProfile.BirthDate, user.NutritionProfile.Gender)), user.NutritionProfile.ActivityLevel),
            currentWeightKg ?? user.NutritionProfile.WeightKg, user.NutritionProfile.DesiredWeightKg, user.NutritionProfile.DailyCalorieTarget,
            user.NutritionProfile.GoalRevision), cancellationToken);
    }

    public async Task<Result<UserWeeklyCheckInProfileModel>> GetWeeklyCheckInProfileAsync(UserId userId, CancellationToken cancellationToken = default,
        DateOnly? goalsFrom = null, DateOnly? goalsTo = null) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        Result<UserWeeklyCheckInProfileModel> result = await ReadAsync(userId, user => new UserWeeklyCheckInProfileModel(user.NutritionProfile.DailyCalorieTarget, GoalHistory: null), cancellationToken);
        if (result.IsFailure || goalsFrom is null) {
            return result;
        }
        UserGoalTimeline history = await ReadGoalHistoryAsync(userId, goalsFrom.Value, goalsTo ?? goalsFrom.Value, cancellationToken);
        return Result.Success(result.Value with { GoalHistory = history });
    }

    private async Task<Result<T>> ReadAsync<T>(UserId userId, Expression<Func<User, T>> projection, CancellationToken cancellationToken) where T : class {
        T? profile = await AccessibleUsers.AsNoTracking().Where(user => user.Id == userId).Select(projection)
            .FirstOrDefaultAsync(cancellationToken);
        return profile is null ? Result.Failure<T>(AuthenticationErrors.InvalidToken) : Result.Success(profile);
    }
}
