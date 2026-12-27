using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Tests;

public sealed class AnalysisFactsTests {
    private static readonly DateOnly Monday = new(2026, 12, 14);
    private static readonly AnalysisNutrients Target = new(2000, 100, 80, 220, 25);

    [Theory]
    [InlineData(0, AnalysisCoverageLevel.Empty)]
    [InlineData(1, AnalysisCoverageLevel.InsufficientData)]
    [InlineData(3, AnalysisCoverageLevel.InsufficientData)]
    [InlineData(4, AnalysisCoverageLevel.Limited)]
    [InlineData(5, AnalysisCoverageLevel.Limited)]
    [InlineData(6, AnalysisCoverageLevel.Full)]
    [InlineData(7, AnalysisCoverageLevel.Full)]
    public void Coverage_UsesDistinctRecordedDates(int days, AnalysisCoverageLevel expected) {
        AnalysisEvidence result = Calculate(Days(days));
        Assert.Equal(days, result.LoggedDays);
        Assert.Equal(expected, result.Level);
        Assert.Equal(days >= 4, result.CanGenerate);
    }

    [Fact]
    public void Tolerances_AreInclusiveOnBothSidesAndPerMetric() {
        AnalysisNutrients[] recorded = [
            new(1800, 90, 68, 187, 20),
            new(2200, 110, 92, 253, 30),
            new(1799, 89, 67, 186, 19),
            new(2201, 111, 93, 254, 31),
        ];
        AnalysisDay[] dates = Days(4);
        AnalysisEvidence result = Calculate([.. dates.Select((day, i) => day with { Recorded = recorded[i] })]);
        Assert.Equal([10d, 10d, 15d, 15d, 20d], result.Metrics.Select(m => m.TolerancePercent));
        Assert.All(result.Metrics, metric => Assert.Equal(2, metric.WithinGoalDays));
    }

    [Fact]
    public void SparseDays_DoNotImplyDailyIntakeOrMissingMeals() {
        AnalysisDay[] days = [.. Days(7).Select(day => day with { Meals = [day.Meals[0]] })];
        AnalysisEvidence sparse = Calculate(days);
        Assert.False(sparse.CanGenerate);
        Assert.Empty(sparse.Facts);
        Assert.Equal(0, sparse.ComparableDays);
        AnalysisFood[] breakfast = [new("Oats", 25, "g"), new("oats", 50, "g")];
        AnalysisDay[] withFood = [.. days.Select(day => day with { Meals = [day.Meals[0] with { Foods = breakfast }] })];
        AnalysisEvidence composition = Calculate(withFood);
        Assert.Equal(AnalysisCoverageLevel.Limited, composition.Level);
        AnalysisFact repeated = Assert.Single(composition.Facts, f => string.Equals(f.Kind, "repeated_food", StringComparison.Ordinal));
        Assert.Equal(7, repeated.Value);
        Assert.Equal(7, repeated.Days.Length);
        Assert.DoesNotContain(composition.Facts, f => string.Equals(f.Kind, "daily_goal", StringComparison.Ordinal));
    }

    [Fact]
    public void UnknownFiberAndPartialDates_DoNotDiluteOtherComparisons() {
        AnalysisDay[] days = Days(7);
        days[0] = days[0] with { Partial = true, Goal = null };
        days[1] = days[1] with { Recorded = Target with { Fiber = null } };
        days[2] = days[2] with { Goal = Target with { Fiber = null } };
        days[3] = days[3] with { Goal = Target with { Fiber = 0 } };
        AnalysisEvidence result = Calculate(days);
        Assert.Equal(6, result.ComparableDays);
        Assert.Equal(3, result.Metrics.Single(m => string.Equals(m.Metric, "fiber_g", StringComparison.Ordinal)).ComparableDays);
        Assert.DoesNotContain(result.Facts, f => string.Equals(f.Metric, "fiber_g", StringComparison.Ordinal));
        Assert.Equal([2, 3, 4, 5, 6, 7], result.Facts.Single(f => string.Equals(f.Metric, "protein_g", StringComparison.Ordinal) && string.Equals(f.Kind, "daily_goal", StringComparison.Ordinal)).Days);
        Assert.Equal(result.Facts.Count, result.Facts.Select(f => f.Id).Distinct(StringComparer.Ordinal).Count());
        Assert.All(result.Facts, fact => Assert.NotEmpty(fact.Days));
    }

    [Fact]
    public void PeriodComparisons_MatchWeekdaysAndUseEachDaysTarget() {
        AnalysisDay[] days = Days(7);
        AnalysisDay[] previous = [.. Days(7).Select(d => d with { Date = d.Date.AddDays(-7) })];
        days[5] = days[5] with { Goal = Target with { Calories = 1600 } };
        days[6] = days[6] with { Goal = Target with { Calories = 1800 } };
        AnalysisEvidence result = Calculate(days, previous);
        AnalysisFact weekend = result.Facts.Single(f => string.Equals(f.Kind, "weekend_vs_weekday", StringComparison.Ordinal) && string.Equals(f.Metric, "kcal", StringComparison.Ordinal));
        Assert.Equal([6, 7], weekend.Days);
        Assert.Equal(300, weekend.Difference);
        AnalysisFact trend = result.Facts.Single(f => string.Equals(f.Kind, "previous_week", StringComparison.Ordinal) && string.Equals(f.Metric, "kcal", StringComparison.Ordinal));
        Assert.Equal(85.71, trend.Difference);
        Assert.Equal("current_vs_previous", trend.Period);
        Assert.Equal(trend.Days, trend.ReferenceDays);
        Assert.DoesNotContain(Calculate(days[..4], previous[1..]).Facts, f => string.Equals(f.Kind, "previous_week", StringComparison.Ordinal));
    }

    private static AnalysisDay[] Days(int count) {
        AnalysisEntry[] meals = [
            new(new TimeOnly(8, 0), "Breakfast", Target, []),
            new(new TimeOnly(16, 0), "Dinner", Target, []),
        ];
        return [.. Enumerable.Range(0, count).Select(i =>
            new AnalysisDay(i + 1, Monday.AddDays(i), Partial: false, Target, Target, meals))];
    }

    private static AnalysisEvidence Calculate(AnalysisDay[] days, AnalysisDay[]? prior = null) =>
        AnalysisFacts.Calculate(new AnalysisSnapshot(DateTime.UnixEpoch, days, prior ?? []));
}
