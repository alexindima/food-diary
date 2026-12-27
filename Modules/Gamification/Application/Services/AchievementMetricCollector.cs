using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Mediator;
using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using FoodDiary.Modules.Gamification.Application.Models;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadDistinctMealDates;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadTotalMealCount;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Gamification.Application.Services;

internal sealed class AchievementMetricCollector(
    ISender activity, IAchievementMetricReader reader, UserId userId, string? profileZoneId, DateTime nowUtc) {
    private readonly TimeZoneInfo _zone = AchievementDays.ResolveZone(profileZoneId);

    public async Task<(AchievementMetricSnapshot Snapshot, int CurrentStreak)> ReadProgressAsync(
        TimeZoneInfo displayZone, IReadOnlyList<DateTime> displayDates, int totalMeals, CancellationToken cancellationToken) {
        DateOnly today = LocalCalendar.DateAt(nowUtc, _zone);
        // A requested display calendar can differ from the persisted calendar used for every badge.
        IReadOnlyList<DateTime> diary = string.Equals(_zone.Id, displayZone.Id, StringComparison.Ordinal)
            ? displayDates
            : await activity.Send(new ReadDistinctMealDatesQuery(userId, DateTime.UnixEpoch,
                LocalCalendar.StartOfDayUtc(today.AddDays(1), _zone).AddTicks(-1), _zone), cancellationToken);
        (AchievementMetricSnapshot snapshot, int current, _) = await CollectAsync(
            today, diary, totalMeals, occurredAtUtc: null, cancellationToken);
        return (snapshot, current);
    }

    public async Task<(AchievementMetricSnapshot Snapshot, DateTime? NextEvaluationUtc)> ReadForAwardsAsync(
        DateTime occurredAtUtc, CancellationToken cancellationToken) {
        DateOnly today = LocalCalendar.DateAt(nowUtc, _zone);
        // Future days schedule a later pass but cannot earn a streak today.
        IReadOnlyList<DateTime> diary = await activity.Send(
            new ReadDistinctMealDatesQuery(userId, DateTime.UnixEpoch, DateTime.MaxValue, _zone), cancellationToken);
        int totalMeals = await activity.Send(new ReadTotalMealCountQuery(userId), cancellationToken);
        (AchievementMetricSnapshot snapshot, _, DateTime? next) = await CollectAsync(
            today, diary, totalMeals, occurredAtUtc, cancellationToken);
        return (snapshot, next is null ? null : LocalCalendar.StartOfDayUtc(DateOnly.FromDateTime(next.Value), _zone));
    }

    private async Task<(AchievementMetricSnapshot Snapshot, int CurrentStreak, DateTime? NextDay)> CollectAsync(
        DateOnly localDate, IReadOnlyList<DateTime> diary, int totalMeals, DateTime? occurredAtUtc, CancellationToken cancellationToken) {
        var today = localDate.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        var meals = AchievementDays.ThroughToday(diary, today);
        var water = AchievementDays.ThroughToday(await reader.GetWaterDatesAsync(userId, _zone, cancellationToken), today);
        // A delayed worker must retain the first local day that crossed each threshold.
        StreakMilestones? milestones = occurredAtUtc is { } occurred && LocalCalendar.DateAt(occurred, _zone) < localDate
            ? new StreakMilestones(_zone, meals.Dates, water.Dates)
            : null;
        (int current, int longest) = GamificationCalculator.CalculateStreaks(meals.Dates, today, milestones);
        var snapshot = new AchievementMetricSnapshot(longest, totalMeals,
            await reader.GetCompletedAcademyArticleCountAsync(userId, cancellationToken),
            meals.Dates.Count, water.Dates.Count, await reader.GetRecipeCountAsync(userId, cancellationToken)) {
            Milestones = milestones,
        };
        DateTime? next = meals.NextDay is null || water.NextDay < meals.NextDay ? water.NextDay : meals.NextDay;
        return (snapshot, current, next);
    }
}
