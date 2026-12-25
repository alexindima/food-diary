using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadDistinctMealDates;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadTotalMealCount;
using FoodDiary.Mediator;
using FoodDiary.Modules.Gamification.Contracts.Commands.ReconcileAchievements;
using FoodDiary.Modules.Gamification.Application.Services;
using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using FoodDiary.Modules.Gamification.Application.Common;
using FoodDiary.Modules.Gamification.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Gamification.Application.Commands.ReconcileAchievements;

public sealed class ReconcileAchievementsCommandHandler(
    ISender mealActivityReadService,
    IAchievementMetricReader achievementMetricReader,
    IAchievementAwardService achievementAwardService,
    IUserGamificationProfileReadService profiles,
    TimeProvider timeProvider) : IRequestHandler<ReconcileAchievementsCommand, DateTime?> {
    public async Task<DateTime?> Handle(ReconcileAchievementsCommand request, CancellationToken cancellationToken) {
        UserId userId = request.UserId;
        DateTime occurredAtUtc = request.OccurredAtUtc;
        Result<UserGamificationProfileModel> profile = await profiles.GetGamificationProfileAsync(userId, cancellationToken);
        if (profile.IsFailure) {
            // The account may have been retired while its evaluation was queued.
            return null;
        }

        // Only the persisted calendar controls permanent awards. Legacy accounts default to UTC.
        TimeZoneInfo zone = AchievementDays.ResolveZone(profile.Value.TimeZoneId);
        DateOnly localDate = LocalCalendar.DateAt(timeProvider.GetUtcNow().UtcDateTime, zone);
        var today = localDate.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        // Read ordered local day labels once. Future days schedule a later pass but cannot earn a streak today.
        IReadOnlyList<DateTime> mealDates = await mealActivityReadService.Send(
            new ReadDistinctMealDatesQuery(userId, DateTime.UnixEpoch, DateTime.MaxValue, zone), cancellationToken);
        var meals = AchievementDays.ThroughToday(mealDates, today);
        var water = AchievementDays.ThroughToday(
            await achievementMetricReader.GetWaterDatesAsync(userId, zone, cancellationToken), today);
        // A delayed evaluation can span several local days. The scheduled instant alone
        // cannot identify when each new threshold became eligible.
        StreakMilestones? milestones = LocalCalendar.DateAt(occurredAtUtc, zone) < localDate
            ? new StreakMilestones(zone, meals.Dates, water.Dates)
            : null;
        (_, int longestStreak) = GamificationCalculator.CalculateStreaks(meals.Dates, today, milestones);
        int totalMeals = await mealActivityReadService.Send(new ReadTotalMealCountQuery(userId), cancellationToken);
        int totalAcademyArticlesRead = await achievementMetricReader
            .GetCompletedAcademyArticleCountAsync(userId, cancellationToken);
        int recipes = await achievementMetricReader.GetRecipeCountAsync(userId, cancellationToken);
        var metrics = new AchievementMetricSnapshot(
            longestStreak, totalMeals, totalAcademyArticlesRead, meals.Dates.Count, water.Dates.Count, recipes) {
            Milestones = milestones,
        };
        await achievementAwardService.EvaluateAndGrantAsync(userId, metrics, cancellationToken, occurredAtUtc);
        DateTime? next = meals.NextDay is null || water.NextDay < meals.NextDay ? water.NextDay : meals.NextDay;
        return next is null ? null : LocalCalendar.StartOfDayUtc(DateOnly.FromDateTime(next.Value), zone);
    }
}
