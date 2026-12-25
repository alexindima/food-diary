using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Gamification.Domain.Contracts.Enums;
using FoodDiary.Modules.Gamification.Domain.ValueObjects;

namespace FoodDiary.Modules.Gamification.Application.Models;

internal sealed class StreakMilestones(TimeZoneInfo zone, IReadOnlyList<DateTime> mealDays, IReadOnlyList<DateTime> waterDays) {
    private readonly List<DateOnly> _firstReached = [];

    public void RecordNewLongest(DateOnly day) => _firstReached.Add(day);

    public DateTime ResolveEarnedAtUtc(AchievementTarget target, DateTime occurredAtUtc) {
        if (target.Threshold <= 0) {
            return occurredAtUtc;
        }
        DateOnly? reached = target.Metric switch {
            AchievementMetric.LongestStreak => _firstReached[target.Threshold - 1],
            AchievementMetric.TotalDiaryDays => DateOnly.FromDateTime(mealDays[^target.Threshold]),
            AchievementMetric.TotalWaterDays => DateOnly.FromDateTime(waterDays[^target.Threshold]),
            _ => null,
        };
        if (reached is null) {
            return occurredAtUtc;
        }

        DateTime firstEligibleUtc = LocalCalendar.StartOfDayUtc(reached.Value, zone);
        return firstEligibleUtc > occurredAtUtc ? firstEligibleUtc : occurredAtUtc;
    }
}
