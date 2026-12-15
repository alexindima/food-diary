using FoodDiary.Modules.Exercises.Contracts.Models;
using FoodDiary.Modules.Tdee.Contracts.Models;
using FoodDiary.Modules.Tdee.Application.Common;
using FoodDiary.Modules.Tdee.Application.Services;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;

namespace FoodDiary.Modules.Tdee.Application.Tests;

[ExcludeFromCodeCoverage]
public class TdeeCalculatorTests {
    private static readonly Guid TestUserId = Guid.NewGuid();

    [Fact]
    public void CalculateAdaptive_WithTooFewWeightEntries_ReturnsInsufficient() {
        DateTime baseDate = DateTime.UnixEpoch;
        IReadOnlyList<WeightEntryModel> weights = CreateWeightEntries(2, startDate: baseDate, startWeight: 80);
        IReadOnlyDictionary<DateTime, double> dailyCalories = CreateDailyCalories(20, startDate: baseDate, caloriesPerDay: 2000);

        AdaptiveTdeeResult result = TdeeCalculator.CalculateAdaptive(weights, dailyCalories, 30);

        Assert.False(result.HasData);
        Assert.Equal(TdeeConfidence.None, result.Confidence);
    }

    [Fact]
    public void CalculateAdaptive_WithTooFewDays_ReturnsInsufficient() {
        DateTime baseDate = DateTime.UnixEpoch;
        IReadOnlyList<WeightEntryModel> weights = CreateWeightEntries(5, startDate: baseDate, startWeight: 80);
        IReadOnlyDictionary<DateTime, double> dailyCalories = CreateDailyCalories(20, startDate: baseDate, caloriesPerDay: 2000);

        AdaptiveTdeeResult result = TdeeCalculator.CalculateAdaptive(weights, dailyCalories, 13);

        Assert.False(result.HasData);
    }

    [Fact]
    public void CalculateAdaptive_WithTooFewCalorieDays_ReturnsInsufficient() {
        DateTime baseDate = DateTime.UtcNow.AddDays(-30);
        IReadOnlyList<WeightEntryModel> weights = CreateWeightEntries(5, startDate: baseDate, startWeight: 80);
        IReadOnlyDictionary<DateTime, double> dailyCalories = CreateDailyCalories(13, startDate: baseDate, caloriesPerDay: 2000);

        AdaptiveTdeeResult result = TdeeCalculator.CalculateAdaptive(weights, dailyCalories, 30);

        Assert.False(result.HasData);
    }

    [Fact]
    public void CalculateAdaptive_WithCompressedWeightDates_ReturnsInsufficient() {
        DateTime baseDate = DateTime.UtcNow.AddDays(-10);
        var weights = Enumerable.Range(0, 5)
            .Select(index => CreateWeightEntry(baseDate.AddDays(index), 80))
            .ToList();
        IReadOnlyDictionary<DateTime, double> dailyCalories = CreateDailyCalories(20, startDate: baseDate.AddDays(-10), caloriesPerDay: 2000);

        AdaptiveTdeeResult result = TdeeCalculator.CalculateAdaptive(weights, dailyCalories, 30);

        Assert.False(result.HasData);
    }

    [Fact]
    public void CalculateAdaptive_WithUnreasonableTdee_ReturnsInsufficient() {
        DateTime baseDate = DateTime.UtcNow.AddDays(-30);
        IReadOnlyList<WeightEntryModel> weights = CreateWeightEntries(10, startDate: baseDate, startWeight: 80, weightChangePerEntry: 1);
        IReadOnlyDictionary<DateTime, double> dailyCalories = CreateDailyCalories(30, startDate: baseDate, caloriesPerDay: 900);

        AdaptiveTdeeResult result = TdeeCalculator.CalculateAdaptive(weights, dailyCalories, 30);

        Assert.False(result.HasData);
    }

    [Theory]
    [InlineData(799, null)]
    [InlineData(800, 800d)]
    [InlineData(2000, 2000d)]
    [InlineData(6000, 6000d)]
    [InlineData(6001, null)]
    public void CalculateAdaptive_WithStableWeight_AcceptsOnlyPlausibleEnergy(
        double dailyIntake, double? expectedTdee) {
        DateTime baseDate = DateTime.UnixEpoch;
        IReadOnlyList<WeightEntryModel> weights = CreateWeightEntries(10, baseDate, startWeight: 80);
        IReadOnlyDictionary<DateTime, double> dailyCalories = CreateDailyCalories(30, baseDate, dailyIntake);

        AdaptiveTdeeResult result = TdeeCalculator.CalculateAdaptive(weights, dailyCalories, 30);

        Assert.Multiple(
            () => Assert.Equal(expectedTdee.HasValue, result.HasData),
            () => Assert.Equal(expectedTdee, result.AdaptiveTdee));
    }

    [Fact]
    public void CalculateAdaptive_WithWeightLoss_UsesElapsedDaysAndReportsWeeklyTrend() {
        DateTime baseDate = DateTime.UnixEpoch;
        IReadOnlyList<WeightEntryModel> weights = CreateWeightEntries(10, baseDate, startWeight: 80, weightChangePerEntry: -0.1);
        IReadOnlyDictionary<DateTime, double> dailyCalories = CreateDailyCalories(30, baseDate, caloriesPerDay: 1800);

        AdaptiveTdeeResult result = TdeeCalculator.CalculateAdaptive(weights, dailyCalories, 35);

        // The smoothed loss is 0.637118 kg over 30 days, even when the requested window is longer.
        Assert.True(result.HasData);
        Assert.Multiple(
            () => Assert.Equal(1964, result.AdaptiveTdee),
            () => Assert.Equal(-0.15, result.WeightTrendPerWeek));
    }

    [Theory]
    [InlineData(12, 30, 30, TdeeConfidence.High)]
    [InlineData(10, 25, 28, TdeeConfidence.High)]
    [InlineData(9, 25, 28, TdeeConfidence.Medium)]
    [InlineData(10, 24, 28, TdeeConfidence.Medium)]
    [InlineData(10, 25, 27, TdeeConfidence.Medium)]
    [InlineData(5, 20, 30, TdeeConfidence.Medium)]
    [InlineData(5, 18, 21, TdeeConfidence.Medium)]
    [InlineData(4, 18, 21, TdeeConfidence.Low)]
    [InlineData(5, 17, 21, TdeeConfidence.Low)]
    [InlineData(5, 18, 20, TdeeConfidence.Low)]
    public void CalculateAdaptive_ConfidenceDependsOnWeightCountLoggedDaysAndWeightSpan(
        int weightCount, int loggedDays, int weightSpanDays, TdeeConfidence expected) {
        DateTime baseDate = DateTime.UnixEpoch;
        IReadOnlyList<WeightEntryModel> weights = CreateWeightEntries(weightCount, baseDate, startWeight: 80, spanDays: weightSpanDays);
        IReadOnlyDictionary<DateTime, double> dailyCalories = CreateDailyCalories(loggedDays, baseDate, caloriesPerDay: 2000);

        AdaptiveTdeeResult result = TdeeCalculator.CalculateAdaptive(weights, dailyCalories, 30);

        Assert.True(result.HasData);
        Assert.Multiple(
            () => Assert.Equal(expected, result.Confidence),
            () => Assert.Equal(loggedDays, result.DataDaysUsed));
    }

    [Theory]
    [InlineData(3, -1, -0.6, 2660)]
    [InlineData(3, 0, 0, 2000)]
    [InlineData(3, 1, 0.6, 1340)]
    [InlineData(4, -1, -0.81, 2887)]
    [InlineData(4, 1, 0.81, 1113)]
    public void CalculateAdaptive_SparseSamplesPreserveTrendInEitherOrder(
        int count, double step, double weeklyChange, double expectedTdee) {
        IReadOnlyList<WeightEntryModel> weights = CreateWeightEntries(count, DateTime.UnixEpoch, 80, step, spanDays: 21);
        IReadOnlyDictionary<DateTime, double> calories = CreateDailyCalories(21, DateTime.UnixEpoch, 2000);

        AdaptiveTdeeResult result = TdeeCalculator.CalculateAdaptive([.. weights.Reverse()], calories, periodDays: 21);

        Assert.Multiple(
            () => Assert.Equal(weeklyChange, result.WeightTrendPerWeek),
            () => Assert.Equal(expectedTdee, result.AdaptiveTdee),
            () => Assert.Equal(TdeeConfidence.Low, result.Confidence));
    }

    [Fact]
    public void CalculateAdaptive_WithMinimumData_AveragesDailyIntakeWithLowConfidence() {
        DateTime baseDate = DateTime.UnixEpoch;
        WeightEntryModel[] weights = [
            CreateWeightEntry(baseDate, 80),
            CreateWeightEntry(baseDate.AddDays(7), 79.9),
            CreateWeightEntry(baseDate.AddDays(14), 80),
        ];
        var dailyCalories = Enumerable.Range(0, 14)
            .ToDictionary(day => baseDate.AddDays(day), day => day % 2 == 0 ? 1800d : 2200d);

        AdaptiveTdeeResult result = TdeeCalculator.CalculateAdaptive(weights, dailyCalories, 14);

        Assert.True(result.HasData);
        Assert.Multiple(
            () => Assert.Equal(2000, result.AdaptiveTdee),
            () => Assert.Equal(0, result.WeightTrendPerWeek),
            () => Assert.Equal(TdeeConfidence.Low, result.Confidence));
    }

    [Fact]
    public void SuggestCalorieTargetForProfile_RequiresAnEnergyEstimate() {
        Assert.Throws<ArgumentNullException>("tdee", () =>
            TdeeCalculator.SuggestCalorieTargetForProfile(null!, currentWeight: null, desiredWeight: null));
    }

    [Theory]
    [InlineData(null, null)]
    [InlineData(80d, null)]
    [InlineData(null, 80d)]
    public void SuggestCalorieTarget_WithIncompleteWeightGoal_ReturnsRoundedEstimate(
        double? currentWeight, double? desiredWeight) {
        double? target = TdeeCalculator.SuggestCalorieTargetForProfile(
            EstimatedDailyEnergyKcal.FromOptional(1100.5)!,
            CalculationMeasuredWeight.FromOptionalStoredValue(currentWeight),
            CalculationDesiredWeight.FromOptionalStoredValue(desiredWeight));

        Assert.Equal(1100, target);
    }

    [Theory]
    [InlineData(2200, 90, 80, 1700)]
    [InlineData(2200, 60, 70, 2500)]
    [InlineData(2200, 80, 80, 2200)]
    [InlineData(1300, 90, 70, 1200)]
    public void SuggestCalorieTarget_AdjustsForWeightGoalAndRespectsMinimum(
        double adaptiveTdee, double currentWeight, double desiredWeight, double expectedTarget) {
        double? target = TdeeCalculator.SuggestCalorieTarget(adaptiveTdee, currentWeight, desiredWeight);

        Assert.Equal(expectedTarget, target);
    }

    [Theory]
    [InlineData(null, 2000d)]
    [InlineData(2000d, null)]
    [InlineData(2000d, 0d)]
    [InlineData(2000d, -1d)]
    public void GetGoalAdjustmentHintForProfile_WithoutUsableEnergyOrTarget_ReturnsNull(double? estimate, double? target) {
        string? hint = TdeeCalculator.GetGoalAdjustmentHintForProfile(
            EstimatedDailyEnergyKcal.FromOptional(estimate),
            DailyCalorieTargetKcal.FromOptional(target),
            CalculationMeasuredWeight.FromOptionalStoredValue(80),
            CalculationDesiredWeight.FromOptionalStoredValue(70));

        Assert.Null(hint);
    }

    [Theory]
    [InlineData(2200, 1200, 90, 80, "hint.deficit_too_aggressive")]
    [InlineData(2200, 1500, 90, 80, "hint.deficit_moderate")]
    [InlineData(2200, 1800, 90, 80, "hint.deficit_moderate")]
    [InlineData(2200, 1900, 90, 80, "hint.deficit_mild")]
    [InlineData(2200, 2000, 90, 80, "hint.deficit_mild")]
    [InlineData(2200, 2200, 90, 80, "hint.deficit_mild")]
    [InlineData(2200, 2300, 90, 80, "hint.surplus_while_losing_goal")]
    [InlineData(2200, 1899, 80, 80, "hint.review_goals")]
    [InlineData(2200, 1900, 80, 80, "hint.maintenance_on_track")]
    [InlineData(2200, 2200, 80, 80, "hint.maintenance_on_track")]
    [InlineData(2200, 2500, 80, 80, "hint.maintenance_on_track")]
    [InlineData(2200, 2501, 80, 80, "hint.review_goals")]
    [InlineData(2200, 1500, 70, 80, "hint.review_goals")]
    [InlineData(2200, 2300, 70, 80, "hint.surplus_moderate")]
    [InlineData(2200, 2500, 70, 80, "hint.surplus_moderate")]
    [InlineData(2200, 2700, 70, 80, "hint.surplus_moderate")]
    [InlineData(2200, 2800, 70, 80, "hint.surplus_too_aggressive")]
    public void GetGoalAdjustmentHint_ReturnsExpectedHintForGoalState(
        double adaptiveTdee,
        double currentTarget,
        double currentWeight,
        double desiredWeight,
        string expected) {
        string? hint = TdeeCalculator.GetGoalAdjustmentHintForProfile(
            EstimatedDailyEnergyKcal.FromOptional(adaptiveTdee),
            DailyCalorieTargetKcal.FromOptional(currentTarget),
            CalculationMeasuredWeight.FromOptionalStoredValue(currentWeight),
            CalculationDesiredWeight.FromOptionalStoredValue(desiredWeight));

        Assert.Equal(expected, hint);
    }

    [Theory]
    [InlineData(30, 2300)]
    [InlineData(3, 2030)]
    public void CalculateAdaptive_WithExercise_IncreasesTdee(int exerciseDays, double expectedTdee) {
        DateTime baseDate = DateTime.UtcNow.AddDays(-30);
        IReadOnlyList<WeightEntryModel> weights = CreateWeightEntries(10, startDate: baseDate, startWeight: 80, weightChangePerEntry: 0);
        IReadOnlyDictionary<DateTime, double> dailyCalories = CreateDailyCalories(30, startDate: baseDate, caloriesPerDay: 2000);

        AdaptiveTdeeResult resultWithout = TdeeCalculator.CalculateAdaptive(weights, dailyCalories, 30);
        IReadOnlyList<ExerciseEntryModel> exercises = CreateExerciseEntries(exerciseDays, startDate: baseDate, caloriesPerDay: 300);
        AdaptiveTdeeResult resultWith = TdeeCalculator.CalculateAdaptive(weights, dailyCalories, 30, exercises);

        Assert.True(resultWithout.HasData);
        Assert.True(resultWith.HasData);
        Assert.Equal(2000, resultWithout.AdaptiveTdee);
        Assert.Equal(expectedTdee, resultWith.AdaptiveTdee);
    }

    [Fact]
    public void CalculateAdaptive_SmoothsNoisyWeightsInChronologicalOrder() {
        DateTime baseDate = DateTime.UnixEpoch;
        // Noisy weights around 80 kg - EMA should smooth them
        var weights = new List<WeightEntryModel>();
        double[] noisy = [80.5, 79.2, 80.8, 79.5, 80.3, 79.8, 80.1, 79.9, 80.0, 80.2];
        double daysPerEntry = 30.0 / (noisy.Length - 1);
        for (int i = noisy.Length - 1; i >= 0; i--) {
            weights.Add(CreateWeightEntry(baseDate.AddDays(i * daysPerEntry), noisy[i]));
        }

        IReadOnlyDictionary<DateTime, double> dailyCalories = CreateDailyCalories(30, startDate: baseDate, caloriesPerDay: 2000);

        AdaptiveTdeeResult result = TdeeCalculator.CalculateAdaptive(weights, dailyCalories, 30);

        Assert.True(result.HasData);
        Assert.Multiple(
            () => Assert.Equal(2035, result.AdaptiveTdee),
            () => Assert.Equal(-0.03, result.WeightTrendPerWeek));
    }

    private static IReadOnlyList<ExerciseEntryModel> CreateExerciseEntries(
        int count, DateTime startDate, double caloriesPerDay) {
        var entries = new List<ExerciseEntryModel>();
        for (int i = 0; i < count; i++) {
            DateTime date = startDate.AddDays(i);
            entries.Add(new ExerciseEntryModel(
                Id: Guid.NewGuid(),
                Date: date,
                ExerciseType: "Running",
                Name: null,
                DurationMinutes: 30,
                CaloriesBurned: caloriesPerDay,
                Notes: null));
        }

        return entries;
    }

    private static IReadOnlyList<WeightEntryModel> CreateWeightEntries(
        int count, DateTime startDate, double startWeight, double weightChangePerEntry = 0, int spanDays = 30) {
        var entries = new List<WeightEntryModel>();
        double daysPerEntry = count > 1 ? (double)spanDays / (count - 1) : 1;
        for (int i = 0; i < count; i++) {
            DateTime date = startDate.AddDays(i * daysPerEntry);
            entries.Add(CreateWeightEntry(date, startWeight + (i * weightChangePerEntry)));
        }

        return entries;
    }

    private static IReadOnlyDictionary<DateTime, double> CreateDailyCalories(int count, DateTime startDate, double caloriesPerDay) =>
        Enumerable.Range(0, count)
            .ToDictionary(index => startDate.AddDays(index).Date, _ => caloriesPerDay);

    private static WeightEntryModel CreateWeightEntry(DateTime date, double weight) =>
        new(Guid.NewGuid(), TestUserId, date, weight);
}
