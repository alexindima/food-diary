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
        Result<UserGamificationProfileModel> userProfileResult =
            await userProfileReadService.GetGamificationProfileAsync(userId, cancellationToken);
        if (userProfileResult.IsFailure) {
            return Result.Failure<GamificationModel>(userProfileResult.Error);
        }

        if (!LocalCalendar.TryResolve(query.TimeZoneId, offsetMinutes: null, out TimeZoneInfo timeZone)) {
            return Result.Failure<GamificationModel>(Errors.Validation.Invalid(nameof(query.TimeZoneId), "Provide a valid calendar time zone."));
        }
        DateTime now = dateTimeProvider.GetUtcNow().UtcDateTime;
        var today = LocalCalendar.DateAt(now, timeZone).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        DateTime dayEnd = LocalCalendar.StartOfDayUtc(DateOnly.FromDateTime(today).AddDays(1), timeZone).AddTicks(-1);
        DateTime streakFrom = DateTime.UnixEpoch;

        IReadOnlyList<DateTime> mealDates = await mealActivityReadService.Send(
            new ReadDistinctMealDatesQuery(userId, streakFrom, dayEnd, timeZone), cancellationToken);
        (int currentStreak, int longestStreak) = GamificationCalculator.CalculateStreaks(mealDates, today);

        int totalMeals = await mealActivityReadService.Send(new ReadTotalMealCountQuery(userId), cancellationToken);
        DateTime weekStart = today.AddDays(-6);
        userProfileResult = await userProfileReadService.GetGamificationProfileAsync(userId, cancellationToken,
            DateOnly.FromDateTime(weekStart), DateOnly.FromDateTime(today));
        if (userProfileResult.IsFailure) {
            return Result.Failure<GamificationModel>(userProfileResult.Error);
        }
        Result<IReadOnlyList<MealNutritionStatisticsBucket>> weeklyCaloriesResult = await statisticsReadService.GetStatisticsAsync(
            userId,
            LocalCalendar.StartOfDayUtc(DateOnly.FromDateTime(weekStart), timeZone),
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
            TimeZoneInfo zone = AchievementDays.ResolveZone(userProfile.TimeZoneId);
            DateOnly localDate = LocalCalendar.DateAt(now, zone);
            // Display statistics can use a requested calendar. Awards always follow the profile.
            IReadOnlyList<DateTime> diary = string.Equals(zone.Id, timeZone.Id, StringComparison.Ordinal) ? mealDates : await mealActivityReadService.Send(
                new ReadDistinctMealDatesQuery(userId, streakFrom, LocalCalendar.StartOfDayUtc(localDate.AddDays(1), zone).AddTicks(-1), zone),
                cancellationToken);
            badges = await ReadProgressAsync(userId, badges, diary, totalMeals, zone, localDate, cancellationToken);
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

    private async Task<IReadOnlyList<BadgeModel>> ReadProgressAsync(
        UserId userId, IReadOnlyList<BadgeModel> badges, IReadOnlyList<DateTime> diary,
        int totalMeals, TimeZoneInfo zone, DateOnly localDate, CancellationToken cancellationToken) {
        var today = localDate.ToDateTime(TimeOnly.MinValue);
        (int current, int longest) = GamificationCalculator.CalculateStreaks(diary, today);
        var water = AchievementDays.ThroughToday(
            await metricReader.GetWaterDatesAsync(userId, zone, cancellationToken), today);
        var metrics = new AchievementMetricSnapshot(longest, totalMeals,
            await metricReader.GetCompletedAcademyArticleCountAsync(userId, cancellationToken),
            diary.Count, water.Dates.Count, await metricReader.GetRecipeCountAsync(userId, cancellationToken));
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
