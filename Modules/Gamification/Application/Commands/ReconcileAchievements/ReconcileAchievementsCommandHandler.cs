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
    TimeProvider timeProvider) : IRequestHandler<ReconcileAchievementsCommand, Unit> {
    public async Task<Unit> Handle(ReconcileAchievementsCommand request, CancellationToken cancellationToken) {
        UserId userId = request.UserId;
        DateTime occurredAtUtc = request.OccurredAtUtc;
        Result<UserGamificationProfileModel> profile = await profiles.GetGamificationProfileAsync(userId, cancellationToken);
        if (profile.IsFailure) {
            // The account may have been retired while its evaluation was queued.
            return Unit.Value;
        }

        // Only the persisted calendar controls permanent awards. Legacy accounts default to UTC.
        if (!LocalCalendar.TryResolve(profile.Value.TimeZoneId, offsetMinutes: null, out TimeZoneInfo zone)) {
            zone = TimeZoneInfo.Utc;
        }
        DateOnly localDate = LocalCalendar.DateAt(timeProvider.GetUtcNow().UtcDateTime, zone);
        var today = localDate.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        DateTime end = LocalCalendar.StartOfDayUtc(localDate.AddDays(1), zone).AddTicks(-1);
        IReadOnlyList<DateTime> mealDates = await mealActivityReadService.Send(
            new ReadDistinctMealDatesQuery(userId, DateTime.UnixEpoch, end, zone), cancellationToken);
        (_, int longestStreak) = GamificationCalculator.CalculateStreaks(mealDates, today);
        int totalMeals = await mealActivityReadService.Send(new ReadTotalMealCountQuery(userId), cancellationToken);
        int totalAcademyArticlesRead = await achievementMetricReader
            .GetCompletedAcademyArticleCountAsync(userId, cancellationToken);
        var metrics = new AchievementMetricSnapshot(longestStreak, totalMeals, totalAcademyArticlesRead);
        await achievementAwardService.EvaluateAndGrantAsync(userId, metrics, cancellationToken, occurredAtUtc);
        return Unit.Value;
    }
}
