using FoodDiary.Modules.Gamification.Domain.Contracts.Enums;
using FoodDiary.Modules.Gamification.Application.Models;
using FoodDiary.Modules.Gamification.Application.Services;
using FoodDiary.Modules.Gamification.Domain.Entities.Achievements;
using System.Globalization;

namespace FoodDiary.Modules.Gamification.Application.Tests;

[ExcludeFromCodeCoverage]
public class GamificationCalculatorTests {
    private static readonly DateTime Today = new(2026, 4, 6, 0, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void CalculateStreaks_WithNoDates_ReturnsZeros() {
        (int current, int longest) = GamificationCalculator.CalculateStreaks([], Today);

        Assert.Equal(0, current);
        Assert.Equal(0, longest);
    }

    [Fact]
    public void CalculateStreaks_WithTodayOnly_ReturnsOneDay() {
        var dates = new List<DateTime> { Today };

        (int current, int longest) = GamificationCalculator.CalculateStreaks(dates, Today);

        Assert.Equal(1, current);
        Assert.Equal(1, longest);
    }

    [Fact]
    public void CalculateStreaks_WithConsecutiveDaysIncludingToday_CalculatesCorrectly() {
        var dates = new List<DateTime> {
            Today,
            Today.AddDays(-1),
            Today.AddDays(-2),
            Today.AddDays(-3),
        };

        (int current, int longest) = GamificationCalculator.CalculateStreaks(dates, Today);

        Assert.Equal(4, current);
        Assert.Equal(4, longest);
    }

    [Fact]
    public void CalculateStreaks_WithGap_ResetsCurrentButTracksLongest() {
        var dates = new List<DateTime> {
            Today,
            Today.AddDays(-1),
            // gap on -2
            Today.AddDays(-3),
            Today.AddDays(-4),
            Today.AddDays(-5),
        };

        (int current, int longest) = GamificationCalculator.CalculateStreaks(dates, Today);

        Assert.Equal(2, current);
        Assert.Equal(3, longest);
    }

    [Fact]
    public void CalculateStreaks_WithYesterdayStart_CountsAsCurrent() {
        var dates = new List<DateTime> {
            Today.AddDays(-1),
            Today.AddDays(-2),
        };

        (int current, int longest) = GamificationCalculator.CalculateStreaks(dates, Today);

        Assert.Equal(2, current);
        Assert.Equal(2, longest);
    }

    [Fact]
    public void CalculateStreaks_WithOldDatesOnly_CurrentIsZero() {
        var dates = new List<DateTime> {
            Today.AddDays(-5),
            Today.AddDays(-6),
            Today.AddDays(-7),
        };

        (int current, int longest) = GamificationCalculator.CalculateStreaks(dates, Today);

        Assert.Equal(0, current);
        Assert.Equal(3, longest);
    }

    [Fact]
    public void CalculateBadges_WithStreakAndMeals_ReturnCorrectEarnedStatus() {
        IReadOnlyList<BadgeModel> badges = GamificationCalculator.CalculateBadges(
            CreateDefinitions(),
            new AchievementMetricSnapshot(LongestStreak: 10, TotalMeals: 75, TotalAcademyArticlesRead: 0));

        BadgeModel streak3 = badges.First(b => string.Equals(b.Key, "streak_3", StringComparison.Ordinal));
        BadgeModel streak7 = badges.First(b => string.Equals(b.Key, "streak_7", StringComparison.Ordinal));
        BadgeModel streak14 = badges.First(b => string.Equals(b.Key, "streak_14", StringComparison.Ordinal));
        BadgeModel meals10 = badges.First(b => string.Equals(b.Key, "meals_10", StringComparison.Ordinal));
        BadgeModel meals50 = badges.First(b => string.Equals(b.Key, "meals_50", StringComparison.Ordinal));
        BadgeModel meals100 = badges.First(b => string.Equals(b.Key, "meals_100", StringComparison.Ordinal));

        Assert.True(streak3.IsEarned);
        Assert.True(streak7.IsEarned);
        Assert.False(streak14.IsEarned);
        Assert.True(meals10.IsEarned);
        Assert.True(meals50.IsEarned);
        Assert.False(meals100.IsEarned);
    }

    [Fact]
    public void CalculateBadges_ReturnsAllTenBadges() {
        IReadOnlyList<BadgeModel> badges = GamificationCalculator.CalculateBadges(
            CreateDefinitions(),
            new AchievementMetricSnapshot(0, 0, 0));

        Assert.Equal(10, badges.Count);
    }

    [Fact]
    public void CalculateBadges_WithAcademyArticles_UsesAcademyMetric() {
        var definition = AchievementDefinition.Create(
            "academy_articles_5", "academy", AchievementMetric.TotalAcademyArticlesRead, 5,
            "5 статей", "5 articles", "Описание", "Description", "school", 1);

        BadgeModel badge = Assert.Single(GamificationCalculator.CalculateBadges(
            [definition],
            new AchievementMetricSnapshot(0, 0, 5)));

        Assert.True(badge.IsEarned);
    }

    [Fact]
    public void GetMetricValue_WithUnknownMetric_Throws() {
        var metrics = new AchievementMetricSnapshot(0, 0, 0);

        Assert.Throws<ArgumentOutOfRangeException>(() =>
            GamificationCalculator.GetMetricValue((AchievementMetric)int.MaxValue, metrics));
    }

    private static IReadOnlyList<AchievementDefinition> CreateDefinitions() {
        var definitions = new List<AchievementDefinition>();
        int sortOrder = 0;
        foreach (int threshold in new[] { 3, 7, 14, 30, 60, 100 }) {
            definitions.Add(AchievementDefinition.Create($"streak_{threshold.ToString(CultureInfo.InvariantCulture)}", "streak", AchievementMetric.LongestStreak, threshold, "Title RU", "Title", "Description RU", "Description", "fire", sortOrder++));
        }

        foreach (int threshold in new[] { 10, 50, 100, 500 }) {
            definitions.Add(AchievementDefinition.Create($"meals_{threshold.ToString(CultureInfo.InvariantCulture)}", "meals", AchievementMetric.TotalMeals, threshold, "Title RU", "Title", "Description RU", "Description", "restaurant", sortOrder++));
        }

        return definitions;
    }

    [Fact]
    public void CalculateHealthScore_WithPerfectInputs_Returns100() {
        int score = GamificationCalculator.CalculateHealthScore(
            currentStreak: 30, weeklyAdherence: 1.0, totalMeals: 100);

        Assert.Equal(100, score);
    }

    [Fact]
    public void CalculateHealthScore_WithZeroInputs_ReturnsZero() {
        int score = GamificationCalculator.CalculateHealthScore(
            currentStreak: 0, weeklyAdherence: 0, totalMeals: 0);

        Assert.Equal(0, score);
    }

    [Fact]
    public void CalculateHealthScore_CapsStreakAt30Days() {
        int score30 = GamificationCalculator.CalculateHealthScore(30, 0, 0);
        int score100 = GamificationCalculator.CalculateHealthScore(100, 0, 0);

        Assert.Equal(score30, score100);
    }

    [Fact]
    public void CalculateWeeklyAdherence_WithAllDaysWithinRange_Returns1() {
        IReadOnlyDictionary<DateTime, double> dailyCalories = Enumerable.Range(0, 7)
            .ToDictionary(index => Today.AddDays(-index).Date, _ => 2000.0);

        WeeklyCalorieGoalProgress adherence = GamificationCalculator.CalculateWeeklyAdherence(
            dailyCalories, _ => 2000, Today);

        Assert.Equal(new WeeklyCalorieGoalProgress(7, 7, 1.0), adherence);
    }

    [Fact]
    public void CalculateWeeklyAdherence_OnlyCountsCalendarDaysWithGoals() {
        IReadOnlyDictionary<DateTime, double> dailyCalories = new Dictionary<DateTime, double> {
            [Today] = 2000,
            [Today.AddDays(-1)] = 2000,
        };

        WeeklyCalorieGoalProgress adherence = GamificationCalculator.CalculateWeeklyAdherence(
            dailyCalories, date => date == Today ? 2000 : 0, Today);

        Assert.Equal(new WeeklyCalorieGoalProgress(1, 1, 1.0), adherence);
    }

    [Fact]
    public void CalculateWeeklyAdherence_WithNoGoal_DoesNotGrantAdherencePointsForLogging() {
        IReadOnlyDictionary<DateTime, double> dailyCalories = new Dictionary<DateTime, double> {
            [Today.Date] = 2000,
        };

        WeeklyCalorieGoalProgress adherence = GamificationCalculator.CalculateWeeklyAdherence(
            dailyCalories, _ => null, Today);

        Assert.Equal(new WeeklyCalorieGoalProgress(0, 0, 0.0), adherence);
        Assert.Equal(0, GamificationCalculator.CalculateHealthScore(0, adherence.Adherence, 1));
    }

    [Fact]
    public void CalculateWeeklyAdherence_WithNoMealsAndNoGoal_Returns0() {
        WeeklyCalorieGoalProgress adherence = GamificationCalculator.CalculateWeeklyAdherence(
            new Dictionary<DateTime, double>(), _ => null, Today);

        Assert.Equal(new WeeklyCalorieGoalProgress(0, 0, 0.0), adherence);
    }

    [Fact]
    public void CalculateWeeklyAdherence_WithGoalButNoPositiveCalories_DoesNotCountDayAsMet() {
        IReadOnlyDictionary<DateTime, double> dailyCalories = new Dictionary<DateTime, double> {
            [Today.Date] = 0,
        };

        WeeklyCalorieGoalProgress adherence = GamificationCalculator.CalculateWeeklyAdherence(
            dailyCalories, _ => 2000, Today);

        Assert.Equal(new WeeklyCalorieGoalProgress(0, 7, 0.0), adherence);
    }

    [Theory]
    [InlineData(1500)]
    [InlineData(2500)]
    public void CalculateWeeklyAdherence_WithCaloriesOutsideTolerance_DoesNotCountDayAsMet(double calories) {
        IReadOnlyDictionary<DateTime, double> dailyCalories = new Dictionary<DateTime, double> {
            [Today.Date] = calories,
        };

        WeeklyCalorieGoalProgress adherence = GamificationCalculator.CalculateWeeklyAdherence(
            dailyCalories, _ => 2000, Today);

        Assert.Equal(new WeeklyCalorieGoalProgress(0, 7, 0.0), adherence);
    }
}
