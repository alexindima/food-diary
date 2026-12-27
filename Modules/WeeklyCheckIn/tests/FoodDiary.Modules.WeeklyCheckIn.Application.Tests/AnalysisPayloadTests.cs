using System.Text.Json;
using FoodDiary.Modules.Meals.Contracts.Models;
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

    private static PreparedAnalysis Prepare(AnalysisSnapshot snapshot) => AnalysisPayload.Prepare(snapshot, "en", trial: false)!;

    private static AnalysisDay[] Week(string label, int offset = 0, int items = 1) {
        var totals = new AnalysisNutrients(500, 20, 10, 60, 4);
        AnalysisFood[] foods = [.. Enumerable.Repeat(new AnalysisFood(label, 50, "g"), items)];
        AnalysisEntry[] meals = [new(new TimeOnly(8, 0), "Breakfast", totals, foods), new(new TimeOnly(12, 0), "Lunch", totals, [])];
        return [.. Enumerable.Range(0, 7).Select(i => new AnalysisDay(i + 1, Monday.AddDays(i + offset), Partial: false,
            new AnalysisNutrients(2000, 90, 80, 210, 20), new AnalysisNutrients(1000, 40, 20, 120, 8), meals))];
    }
}
