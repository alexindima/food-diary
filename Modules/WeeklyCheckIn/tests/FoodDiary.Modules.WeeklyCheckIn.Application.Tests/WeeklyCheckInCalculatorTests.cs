using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Tests;

[ExcludeFromCodeCoverage]
public class WeeklyCheckInCalculatorTests {
    private static readonly Guid TestUserId = Guid.NewGuid();
    private static readonly DateTime WeekStart = new(2026, 3, 30, 0, 0, 0, DateTimeKind.Utc);
    private static readonly LocalDayIntervals Period = new(DateOnly.FromDateTime(WeekStart),
        [.. Enumerable.Range(0, 8).Select(offset => WeekStart.AddDays(offset))]);

    [Fact]
    public void BuildSummary_CountsRecordedZeroCalorieDaysAndExcludesEmptyBuckets() {
        MealNutritionStatisticsBucket loggedZero = CreateNutritionBucket(WeekStart, 0, 0, 0, 0, 0) with { MealCount = 1, TrackedDayCount = 1 };
        MealNutritionStatisticsBucket empty = CreateNutritionBucket(WeekStart.AddDays(1), 0, 0, 0, 0, 0) with { MealCount = 0 };
        WeekSummaryModel summary = BuildSummary([loggedZero, empty]);

        Assert.Multiple(
            () => Assert.Equal(1, summary.DaysLogged),
            () => Assert.Equal(1, summary.MealsLogged),
            () => Assert.Equal(0, summary.TotalCalories),
            () => Assert.Equal(0, summary.AvgDailyCalories),
            () => Assert.Equal(0, summary.AvgLoggedCalories),
            () => Assert.True(summary.Days[0].HasMeals),
            () => Assert.False(summary.Days[1].HasMeals));
    }

    [Fact]
    public void BuildSummary_WithEmptyData_ReturnsZeros() {
        WeekSummaryModel summary = BuildSummary([]);

        Assert.Equal(0, summary.TotalCalories);
        Assert.Equal(0, summary.AvgDailyCalories);
        Assert.Equal(0, summary.MealsLogged);
        Assert.Equal(0, summary.DaysLogged);
        Assert.Null(summary.WeightStart);
        Assert.Null(summary.WaistStart);
        Assert.Null(summary.AvgLoggedCalories);
        Assert.Null(summary.AvgLoggedProteins);
        Assert.Null(summary.AvgLoggedHydrationMl);
        Assert.Equal(7, summary.Days.Count);
        Assert.All(summary.Days, day => Assert.False(day.HasMeals));
    }

    [Fact]
    public void BuildSummary_WithMeals_CalculatesAveragesCorrectly() {
        IReadOnlyList<MealNutritionStatisticsBucket> buckets = [
            CreateNutritionBucket(WeekStart, 700, 40, 25, 80, 8),
            CreateNutritionBucket(WeekStart.AddDays(1), 700, 40, 25, 80, 8),
            CreateNutritionBucket(WeekStart.AddDays(2), 700, 40, 25, 80, 8),
        ];

        WeekSummaryModel summary = BuildSummary(buckets);

        Assert.Equal(2100, summary.TotalCalories);
        Assert.Equal(300, summary.AvgDailyCalories);
        Assert.Equal(700, summary.AvgLoggedCalories);
        Assert.Equal(40, summary.AvgLoggedProteins);
        Assert.Equal(25, summary.AvgLoggedFats);
        Assert.Equal(80, summary.AvgLoggedCarbs);
        Assert.Equal(3, summary.MealsLogged);
        Assert.Equal(3, summary.DaysLogged);
    }

    [Fact]
    public void BuildSummary_WithWeightsAndWaists_TracksStartAndEnd() {
        var weights = new List<WeightEntryModel> {
            CreateWeightEntry(WeekStart, 80),
            CreateWeightEntry(WeekStart.AddDays(6), 79.5),
        };
        var waists = new List<WaistEntryModel> {
            CreateWaistEntry(WeekStart, 85),
            CreateWaistEntry(WeekStart.AddDays(6), 84),
        };

        WeekSummaryModel summary = BuildSummary([], weights, waists);

        Assert.Equal(80, summary.WeightStart);
        Assert.Equal(79.5, summary.WeightEnd);
        Assert.Equal(85, summary.WaistStart);
        Assert.Equal(84, summary.WaistEnd);
    }

    [Fact]
    public void SingleMeasurement_OnlyReportsTheLatestValue() {
        WeekSummaryModel summary = BuildSummary([], [CreateWeightEntry(WeekStart, 81)], [CreateWaistEntry(WeekStart, 96)]);

        Assert.Null(summary.WeightStart);
        Assert.Null(summary.WaistStart);
        Assert.Equal(81, summary.WeightEnd);
        Assert.Equal(96, summary.WaistEnd);
    }

    [Fact]
    public void BuildSummary_WithHydration_CalculatesDailyAverage() {
        WeekSummaryModel summary = BuildSummary([], hydration: new Dictionary<DateOnly, long> {
            [Period.FirstDate] = 1600,
            [Period.FirstDate.AddDays(3)] = 2200,
        });

        Assert.Equal(3800, summary.TotalHydrationMl);
        Assert.Equal(542, summary.AvgDailyHydrationMl);
        Assert.Equal(1900, summary.AvgLoggedHydrationMl);
        Assert.Equal(2, summary.HydrationDaysLogged);
        Assert.Equal(0, summary.DaysLogged);
    }

    [Fact]
    public void BuildTrends_CalculatesDifferences() {
        WeekSummaryModel thisWeek = BuildSummary(
            [CreateNutritionBucket(WeekStart, 2000, 120, 70, 230, 25) with { MealCount = 4 }],
            [CreateWeightEntry(WeekStart, 79.5)], [CreateWaistEntry(WeekStart, 84)],
            new Dictionary<DateOnly, long> { [Period.FirstDate] = 2000 });
        WeekSummaryModel lastWeek = BuildSummary(
            [CreateNutritionBucket(WeekStart, 1714.3, 100, 65, 200, 20)],
            [CreateWeightEntry(WeekStart, 80)], [CreateWaistEntry(WeekStart, 85)],
            new Dictionary<DateOnly, long> { [Period.FirstDate] = 1700, [Period.FirstDate.AddDays(1)] = 1500 });

        WeekTrendModel trends = WeeklyCheckInCalculator.BuildTrends(thisWeek, lastWeek);

        Assert.Equal(285.7, trends.CalorieChange);
        Assert.Equal(20, trends.ProteinChange);
        Assert.Equal(400, trends.HydrationChange);
        Assert.Equal(-0.5, trends.WeightChange);
        Assert.Equal(-1, trends.WaistChange);
        Assert.Equal(3, trends.MealsLoggedChange);
    }

    [Fact]
    public void BuildTrends_WithNullWeights_ReturnsNullChanges() {
        var thisWeek = new WeekSummaryModel(14000, 2000, 120, 70, 230, 21, 7, WeightStart: null, WeightEnd: null, WaistStart: null, WaistEnd: null, 0, 0);
        var lastWeek = new WeekSummaryModel(12000, 1714, 100, 65, 200, 18, 6, WeightStart: null, 80, WaistStart: null, 85, 0, 0);

        WeekTrendModel trends = WeeklyCheckInCalculator.BuildTrends(thisWeek, lastWeek);

        Assert.Null(trends.WeightChange);
        Assert.Null(trends.WaistChange);
    }

    [Fact]
    public void GenerateSuggestions_WhenFewDaysLogged_SuggestsLogMore() {
        var summary = new WeekSummaryModel(6000, 1500, 80, 50, 180, 6, 3, WeightStart: null, WeightEnd: null, WaistStart: null, WaistEnd: null, 0, 0);
        var trends = new WeekTrendModel(0, 0, 0, 0, WeightChange: null, WaistChange: null, 0, 0);

        IReadOnlyList<string> suggestions = WeeklyCheckInCalculator.GenerateSuggestions(summary, trends, 2000);

        Assert.Contains("suggestion.log_more_days", suggestions, StringComparer.Ordinal);
    }

    [Fact]
    public void GenerateSuggestions_WhenOverCalorieGoal_SuggestsOver() {
        WeekSummaryModel summary = BuildSummary([CreateNutritionBucket(WeekStart, 2500, 130, 90, 280, 20)]);
        var trends = new WeekTrendModel(0, 0, 0, 0, WeightChange: null, WaistChange: null, 0, 0);

        IReadOnlyList<string> suggestions = WeeklyCheckInCalculator.GenerateSuggestions(summary, trends, 2000);

        Assert.Contains("suggestion.over_calorie_goal", suggestions, StringComparer.Ordinal);
    }

    [Fact]
    public void GenerateSuggestions_WhenOnTrack_SuggestsOnTrack() {
        WeekSummaryModel summary = BuildSummary([.. Enumerable.Range(0, 5)
            .Select(i => CreateNutritionBucket(WeekStart.AddDays(i), 2000, 120, 70, 230, 22))]);
        var trends = new WeekTrendModel(0, 0, 0, 0, 0, 0, 0, 0);

        IReadOnlyList<string> suggestions = WeeklyCheckInCalculator.GenerateSuggestions(summary, trends, 2000);

        Assert.Contains("suggestion.on_track", suggestions, StringComparer.Ordinal);
    }

    [Fact]
    public void GenerateSuggestions_WhenWeightIncreasing_SuggestsWeightIncreasing() {
        var summary = new WeekSummaryModel(14000, 2000, 120, 70, 230, 21, 7, WeightStart: null, WeightEnd: null, WaistStart: null, WaistEnd: null, 0, 0);
        var trends = new WeekTrendModel(0, 0, 0, 0, 0.8, WaistChange: null, 0, 0);

        IReadOnlyList<string> suggestions = WeeklyCheckInCalculator.GenerateSuggestions(summary, trends, dailyCalorieTarget: null);

        Assert.Contains("suggestion.weight_increasing", suggestions, StringComparer.Ordinal);
    }

    [Fact]
    public void GenerateSuggestions_WhenWeightDecreasing_SuggestsWeightDecreasing() {
        var summary = new WeekSummaryModel(14000, 2000, 120, 70, 230, 21, 7, WeightStart: null, WeightEnd: null, WaistStart: null, WaistEnd: null, 0, 0);
        var trends = new WeekTrendModel(0, 0, 0, 0, -0.8, WaistChange: null, 0, 0);

        IReadOnlyList<string> suggestions = WeeklyCheckInCalculator.GenerateSuggestions(summary, trends, dailyCalorieTarget: null);

        Assert.Contains("suggestion.weight_decreasing", suggestions, StringComparer.Ordinal);
    }

    [Fact]
    public void GenerateSuggestions_WhenLowHydration_SuggestsDrinkMore() {
        WeekSummaryModel summary = BuildSummary([], hydration: new Dictionary<DateOnly, long> { [Period.FirstDate] = 1000 });
        var trends = new WeekTrendModel(0, 0, 0, 0, WeightChange: null, WaistChange: null, 0, 0);

        IReadOnlyList<string> suggestions = WeeklyCheckInCalculator.GenerateSuggestions(summary, trends, dailyCalorieTarget: null);

        Assert.Contains("suggestion.drink_more_water", suggestions, StringComparer.Ordinal);
    }

    [Fact]
    public void GenerateSuggestions_WhenLowProtein_SuggestsLowProtein() {
        WeekSummaryModel summary = BuildSummary([CreateNutritionBucket(WeekStart, 2000, 40, 70, 230, 22)]);
        var trends = new WeekTrendModel(0, 0, 0, 0, WeightChange: null, WaistChange: null, 0, 0);

        IReadOnlyList<string> suggestions = WeeklyCheckInCalculator.GenerateSuggestions(summary, trends, dailyCalorieTarget: null);

        Assert.Contains("suggestion.low_protein", suggestions, StringComparer.Ordinal);
    }

    [Fact]
    public void GenerateSuggestions_WhenNoIssues_SuggestsKeepGoing() {
        var summary = new WeekSummaryModel(14000, 2000, 120, 70, 230, 21, 7, WeightStart: null, WeightEnd: null, WaistStart: null, WaistEnd: null, 14000, 2000);
        var trends = new WeekTrendModel(0, 0, 0, 0, 0, 0, 0, 0);

        IReadOnlyList<string> suggestions = WeeklyCheckInCalculator.GenerateSuggestions(summary, trends, dailyCalorieTarget: null);

        Assert.Contains("suggestion.keep_going", suggestions, StringComparer.Ordinal);
    }

    private static WeekSummaryModel BuildSummary(
        IReadOnlyList<MealNutritionStatisticsBucket> buckets,
        IReadOnlyList<WeightEntryModel>? weights = null,
        IReadOnlyList<WaistEntryModel>? waists = null,
        IReadOnlyDictionary<DateOnly, long>? hydration = null) =>
        WeeklyCheckInCalculator.BuildSummary(Period, TimeZoneInfo.Utc, buckets, weights ?? [], waists ?? [],
            hydration ?? new Dictionary<DateOnly, long>());

    private static MealNutritionStatisticsBucket CreateNutritionBucket(
        DateTime date,
        double calories,
        double proteins,
        double fats,
        double carbs,
        double fiber) =>
        new(date, date, calories, proteins, fats, carbs, fiber, proteins, fats, carbs, fiber, MealCount: 1);

    private static WeightEntryModel CreateWeightEntry(DateTime date, double weight) =>
        new(Guid.NewGuid(), TestUserId, date, weight);

    private static WaistEntryModel CreateWaistEntry(DateTime date, double circumference) =>
        new(Guid.NewGuid(), TestUserId, date, circumference);
}
