using FoodDiary.Modules.Gamification.Domain.Contracts.Enums;
using FoodDiary.Modules.Gamification.Application.Models;
using FoodDiary.Modules.Gamification.Domain.Entities.Achievements;
using FoodDiary.Modules.Gamification.Domain.ValueObjects;

namespace FoodDiary.Modules.Gamification.Application.Services;

public static class GamificationCalculator {
    public static (int CurrentStreak, int LongestStreak) CalculateStreaks(IReadOnlyList<DateTime> sortedDatesDesc, DateTime today) {
        if (sortedDatesDesc.Count == 0) {
            return (0, 0);
        }

        int currentStreak = 0;
        int longestStreak = 0;
        int runStreak = 1;

        DateTime firstDate = sortedDatesDesc[0].Date;
        bool isCurrentRun = firstDate == today || firstDate == today.AddDays(-1);

        if (isCurrentRun) {
            currentStreak = 1;
        }

        for (int i = 1; i < sortedDatesDesc.Count; i++) {
            DateTime prev = sortedDatesDesc[i - 1].Date;
            DateTime curr = sortedDatesDesc[i].Date;
            switch ((prev - curr).Days) {
                case 1:
                    runStreak++;
                    if (isCurrentRun) {
                        currentStreak = runStreak;
                    }

                    break;

                case > 1:
                    longestStreak = Math.Max(longestStreak, runStreak);
                    runStreak = 1;
                    isCurrentRun = false;
                    break;
            }
        }

        longestStreak = Math.Max(longestStreak, runStreak);
        return (currentStreak, longestStreak);
    }

    public static IReadOnlyList<BadgeModel> CalculateBadges(
        IReadOnlyList<AchievementDefinition> definitions,
        AchievementMetricSnapshot metrics) {
        return definitions.Select(definition =>
            ToBadge(definition, IsTargetReached(definition.GetTarget(), metrics))).ToList();
    }

    internal static BadgeModel ToBadge(AchievementDefinition definition, bool isEarned) =>
        new(
            definition.Key,
            definition.Category,
            definition.Threshold,
            isEarned,
            definition.TitleRu,
            definition.TitleEn,
            definition.DescriptionRu,
            definition.DescriptionEn,
            definition.Icon);

    public static int GetMetricValue(AchievementMetric metric, AchievementMetricSnapshot metrics) => metric switch {
        AchievementMetric.LongestStreak => metrics.LongestStreak,
        AchievementMetric.TotalMeals => metrics.TotalMeals,
        AchievementMetric.TotalAcademyArticlesRead => metrics.TotalAcademyArticlesRead,
        _ => throw new ArgumentOutOfRangeException(nameof(metric)),
    };

    public static bool IsTargetReached(AchievementTarget target, AchievementMetricSnapshot metrics) {
        ArgumentNullException.ThrowIfNull(target);
        return GetTargetMetricValue(target, metrics) >= target.Threshold;
    }

    public static int GetTargetMetricValue(AchievementTarget target, AchievementMetricSnapshot metrics) {
        ArgumentNullException.ThrowIfNull(target);
        return GetMetricValue(target.Metric, metrics);
    }

    public static int CalculateHealthScore(
        int currentStreak,
        double weeklyAdherence,
        int totalMeals) {
        double streakScore = Math.Min(currentStreak, 30) / 30.0 * 40;
        double adherenceScore = weeklyAdherence * 40;
        double activityScore = Math.Min(totalMeals, 100) / 100.0 * 20;

        return (int)Math.Round(streakScore + adherenceScore + activityScore, MidpointRounding.ToEven);
    }

    public static WeeklyCalorieGoalProgress CalculateWeeklyAdherence(
        IReadOnlyDictionary<DateTime, double> dailyCalories,
        Func<DateTime, double?> getCalorieTarget,
        DateTime today) {
        DateTime weekStart = today.AddDays(-6);
        int daysInRange = Math.Min(7, (int)(today - weekStart).TotalDays + 1);
        int metDays = 0;
        int daysWithGoal = 0;

        for (int d = 0; d < daysInRange; d++) {
            DateTime date = weekStart.AddDays(d);
            double? target = getCalorieTarget(date);
            if (target is null or <= 0) {
                continue;
            }

            daysWithGoal++;
            double dayCalories = dailyCalories.GetValueOrDefault(date);

            if (!(dayCalories > 0)) {
                continue;
            }

            double ratio = dayCalories / target.Value;
            if (ratio is >= 0.8 and <= 1.2) {
                metDays++;
            }
        }

        double noGoalAdherence = dailyCalories.Count > 0 ? 1.0 : 0.0;
        double adherence = daysWithGoal > 0 ? (double)metDays / daysWithGoal : noGoalAdherence;
        return new WeeklyCalorieGoalProgress(metDays, daysWithGoal, adherence);
    }
}
