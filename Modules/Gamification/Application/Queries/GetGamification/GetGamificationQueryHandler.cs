using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadDistinctMealDates;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadTotalMealCount;
using FoodDiary.Modules.Gamification.Application.Services;
using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using FoodDiary.Modules.Gamification.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Gamification.Application.Common;
using FoodDiary.Modules.Gamification.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;

namespace FoodDiary.Modules.Gamification.Application.Queries.GetGamification;

public sealed class GetGamificationQueryHandler(
    ISender mealActivityReadService,
    IMealNutritionStatisticsReadService statisticsReadService,
    IUserGamificationProfileReadService userProfileReadService,
    IAchievementBadgeReader badgeReader,
    IAchievementMetricReader metricReader,
    TimeProvider dateTimeProvider,
    ICurrentUserAccessService currentUserAccessService)
    : IQueryHandler<GetGamificationQuery, Result<GamificationModel>> {
    public async Task<Result<GamificationModel>> Handle(
        GetGamificationQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<GamificationModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        bool validZone = LocalCalendar.TryResolve(query.TimeZoneId, offsetMinutes: null, out TimeZoneInfo timeZone);
        DateTime now = validZone ? dateTimeProvider.GetUtcNow().UtcDateTime : default;
        DateOnly? lastDay = validZone ? LocalCalendar.DateAt(now, timeZone) : null;
        DateOnly? firstDay = lastDay?.AddDays(-6);
        // Preserve the profile error before calendar validation, without reading dated goals for an invalid zone.
        Result<UserGamificationProfileModel> userProfileResult =
            await userProfileReadService.GetGamificationProfileAsync(userId, cancellationToken, firstDay, lastDay);
        if (userProfileResult.IsFailure) {
            return Result.Failure<GamificationModel>(userProfileResult.Error);
        }
        if (lastDay is null || firstDay is null) {
            return Result.Failure<GamificationModel>(Errors.Validation.Invalid(nameof(query.TimeZoneId), "Provide a valid calendar time zone."));
        }

        var today = lastDay.Value.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        DateTime dayEnd = LocalCalendar.StartOfDayUtc(lastDay.Value.AddDays(1), timeZone).AddTicks(-1);
        IReadOnlyList<DateTime> mealDates = await mealActivityReadService.Send(
            new ReadDistinctMealDatesQuery(userId, DateTime.UnixEpoch, dayEnd, timeZone), cancellationToken);
        (int currentStreak, int longestStreak) = GamificationCalculator.CalculateStreaks(mealDates, today);
        int totalMeals = await mealActivityReadService.Send(new ReadTotalMealCountQuery(userId), cancellationToken);
        Result<IReadOnlyList<MealNutritionStatisticsBucket>> weeklyCaloriesResult = await statisticsReadService.GetStatisticsAsync(
            userId,
            LocalCalendar.StartOfDayUtc(firstDay.Value, timeZone),
            dayEnd,
            quantizationDays: 1,
            cancellationToken, timeZone);
        if (weeklyCaloriesResult.IsFailure) {
            return Result.Failure<GamificationModel>(weeklyCaloriesResult.Error);
        }

        UserGamificationProfileModel userProfile = userProfileResult.Value;
        WeeklyCalorieGoalProgress weeklyGoalProgress = GamificationCalculator.CalculateWeeklyAdherence(
            ToDailyCalories(weeklyCaloriesResult.Value, timeZone), userProfile.GetCalorieTargetForDate, today);

        IReadOnlyList<BadgeModel> badges = await badgeReader.GetBadgesAsync(userId, cancellationToken);
        if (badges.Count > 0) {
            var collector = new AchievementMetricCollector(mealActivityReadService, metricReader, userId, userProfile.TimeZoneId, now);
            (AchievementMetricSnapshot snapshot, int current) = await collector.ReadProgressAsync(
                timeZone, mealDates, totalMeals, cancellationToken);
            badges = ApplyProgress(badges, snapshot, current);
        }
        int healthScore = GamificationCalculator.CalculateHealthScore(currentStreak, weeklyGoalProgress.Adherence, totalMeals);

        return Result.Success(new GamificationModel(
            currentStreak,
            longestStreak,
            totalMeals,
            healthScore,
            weeklyGoalProgress.Adherence,
            badges) {
            WeeklyGoalProgress = weeklyGoalProgress,
        });
    }

    private static IReadOnlyList<BadgeModel> ApplyProgress(
        IReadOnlyList<BadgeModel> badges, AchievementMetricSnapshot metrics, int current) {
        return [.. badges.Select(badge => {
            int value = badge.Metric == AchievementMetric.LongestStreak
                ? current
                : GamificationCalculator.GetMetricValue(badge.Metric, metrics);
            return badge with { Progress = badge.IsEarned ? badge.Threshold : Math.Min(value, badge.Threshold) };
        })];
    }

    private static IReadOnlyDictionary<DateTime, double> ToDailyCalories(IReadOnlyList<MealNutritionStatisticsBucket> buckets, TimeZoneInfo timeZone) =>
        buckets
            .Where(static bucket => bucket.TotalCalories > 0)
            .ToDictionary(bucket => LocalCalendar.DateAt(bucket.DateFrom, timeZone).ToDateTime(TimeOnly.MinValue), static bucket => bucket.TotalCalories);
}
