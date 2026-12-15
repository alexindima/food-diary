using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Gamification.Domain.Contracts.Enums;
using FoodDiary.Modules.Gamification.Domain.ValueObjects;

namespace FoodDiary.Modules.Gamification.Application.Models;

internal sealed class StreakMilestones(TimeZoneInfo zone) {
    private readonly List<DateOnly> _firstReached = [];

    public void RecordNewLongest(DateOnly day) => _firstReached.Add(day);

    public DateTime ResolveEarnedAtUtc(AchievementTarget target, DateTime occurredAtUtc) {
        if (target.Metric != AchievementMetric.LongestStreak || target.Threshold <= 0) {
            return occurredAtUtc;
        }

        DateTime firstEligibleUtc = LocalCalendar.StartOfDayUtc(_firstReached[target.Threshold - 1], zone);
        return firstEligibleUtc > occurredAtUtc ? firstEligibleUtc : occurredAtUtc;
    }
}
