using System.Text.Json;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Usda.Contracts.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Tests;

public sealed class AnalysisPayloadTests {
    private static readonly DateOnly Monday = new(2026, 12, 21);

    [Fact]
    public void Version_FollowsDiaryAndGoalChangesButNotTimeOrPreviousFoodLabels() {
        AnalysisDay[] days = Week("Oats");
        AnalysisDay[] prior = Week("Private", offset: -7);
        var original = new AnalysisSnapshot(DateTime.UnixEpoch, days, prior);
        PreparedAnalysis prepared = Prepare(original);
        Assert.NotNull(prepared.Input);
        Assert.Contains(prepared.Evidence.Facts, f => string.Equals(f.Kind, "previous_week", StringComparison.Ordinal));
        Assert.DoesNotContain("Private", JsonSerializer.Serialize(prepared.Input), StringComparison.Ordinal);
        Assert.Equal(prepared.DataVersion, Prepare(original with {
            CutoffUtc = DateTime.UnixEpoch.AddHours(3),
            Previous = Week("Other", offset: -7),
        }).DataVersion, StringComparer.Ordinal);
        Assert.NotEqual(prepared.DataVersion, Prepare(original with { Days = Week("Rice") }).DataVersion, StringComparer.Ordinal);
        AnalysisDay[] updated = [.. days];
        updated[6] = updated[6] with { Goal = updated[6].Goal! with { Calories = 2200 } };
        Assert.NotEqual(prepared.DataVersion, Prepare(original with { Days = updated }).DataVersion, StringComparer.Ordinal);
        string display = AnalysisPayload.DisplayFacts(prepared);
        Assert.Equal(prepared.CutoffUtc, AnalysisPayload.Cutoff(display));
        Assert.DoesNotContain("meals", display, StringComparison.Ordinal);
    }

    [Fact]
    public void OversizedInput_IsRejectedWithoutDroppingLastDay() {
        AnalysisDay[] days = Week(new string('я', 100), items: 25);
        var snapshot = new AnalysisSnapshot(DateTime.UnixEpoch, days, []);
        Assert.Null(AnalysisPayload.Prepare(snapshot, "ru", trial: false));
    }

    [Fact]
    public void InsufficientAndEmptyInputs_AreNeverEligibleForTransfer() {
        PreparedAnalysis empty = Prepare(new AnalysisSnapshot(DateTime.UnixEpoch, [], []));
        Assert.Equal(AnalysisCoverageLevel.Empty, empty.Evidence.Level);
        Assert.Null(empty.Input);
        PreparedAnalysis shortWeek = Prepare(new AnalysisSnapshot(DateTime.UnixEpoch, Week("Oats")[..3], []));
        Assert.Equal(AnalysisCoverageLevel.InsufficientData, shortWeek.Evidence.Level);
        Assert.Null(shortWeek.Input);
    }

    [Fact]
    public void Nutrients_FreezeSeparateCompleteDaySetsWithoutImputingMissingAmounts() {
        AnalysisDay[] days = Week("Oats");
        days[4] = days[4] with { Partial = true };
        days[5] = days[5] with { Meals = [days[5].Meals[0]] };
        days[6] = days[6] with { Meals = [days[6].Meals[0], days[6].Meals[0]] };
        var original = new AnalysisSnapshot(DateTime.UnixEpoch, days, []);
        WeeklyMicronutrientDay[] samples = [
            .. days.Select(d => new WeeklyMicronutrientDay(d.Date, "calcium_mg", d.Number * 100, 1300)),
            .. days.Skip(1).Select(d => new WeeklyMicronutrientDay(d.Date, "iron_mg", 6, 18)),
        ];
        PreparedAnalysis prepared = Prepare(original with { Micronutrients = samples });
        Assert.StartsWith("diary-v1:", Prepare(original).DataVersion, StringComparison.Ordinal);
        Assert.StartsWith(AnalysisPayload.QualityPrefix, prepared.DataVersion, StringComparison.Ordinal);
        AnalysisEvidence frozen = AnalysisPayload.Evidence(AnalysisPayload.DisplayFacts(prepared))!;
        AnalysisFact fact = Assert.Single(frozen.Facts, f => f.Kind is "micronutrient");
        Assert.Equal("calcium_mg", fact.Metric);
        Assert.Equal([1, 2, 3, 4], fact.Days);
        Assert.Equal(250, fact.Value);
        Assert.Equal(1300, fact.Reference);
        samples[0] = samples[0] with { Amount = 0 };
        Assert.NotEqual(prepared.DataVersion, Prepare(original with { Micronutrients = samples }).DataVersion, StringComparer.Ordinal);
    }

    [Theory]
    [InlineData(18, 8, 0)]
    [InlineData(17, 8, 3)]
    [InlineData(18, -1, 3)]
    [InlineData(18, double.NaN, 3)]
    public void DuplicateOrInvalidSamples_CannotSupportAnEstimate(double reference, double amount, int index) {
        AnalysisDay[] days = Week("Oats");
        WeeklyMicronutrientDay[] samples = [
            .. days.Take(3).Select(d => new WeeklyMicronutrientDay(d.Date, "iron_mg", 8, 18)),
            new(days[index].Date, "iron_mg", amount, reference),
        ];
        var snapshot = new AnalysisSnapshot(DateTime.UnixEpoch, days, []) { Micronutrients = samples };
        Assert.DoesNotContain(Prepare(snapshot).Evidence.Facts, f => f.Kind is "micronutrient");
    }

    private static PreparedAnalysis Prepare(AnalysisSnapshot snapshot) => AnalysisPayload.Prepare(snapshot, "en", trial: false)!;

    private static AnalysisDay[] Week(string label, int offset = 0, int items = 1) {
        var totals = new AnalysisNutrients(500, 20, 10, 60, 4);
        AnalysisFood[] foods = [.. Enumerable.Repeat(new AnalysisFood(label, 50, "g"), items)];
        AnalysisEntry[] meals = [new(new TimeOnly(8, 0), "Breakfast", totals, foods), new(new TimeOnly(12, 0), "Lunch", totals, [])];
        return [.. Enumerable.Range(0, 7).Select(i => new AnalysisDay(i + 1, Monday.AddDays(i + offset), Partial: false,
            new AnalysisNutrients(2000, 90, 80, 210, 20), new AnalysisNutrients(1000, 40, 20, 120, 8), meals))];
    }
}
