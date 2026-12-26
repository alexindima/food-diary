using FoodDiary.Modules.Cycles.Contracts.Models;
using FoodDiary.Modules.Cycles.Domain.Contracts.Enums;
using FoodDiary.Modules.Dashboard.Application.Services;

namespace FoodDiary.Modules.Dashboard.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class DashboardCycleProjectionTests {
    private static readonly DateOnly Monday = new(2025, 12, 29);

    [Fact]
    public void ForWeek_OmitsHiddenAndMissingCycles() {
        Assert.Null(DashboardCycleProjection.ForWeek(cycle: null, Monday));
        Assert.Null(DashboardCycleProjection.ForWeek(CreateCycle() with { HideFromDashboard = true }, Monday));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(3)]
    [InlineData(6)]
    public void ForWeek_RetainsEditableNotesForEachSelectableDayAcrossYears(int offset) {
        CycleModel source = CreateCycle();
        CycleModel snapshot = Assert.IsType<CycleModel>(DashboardCycleProjection.ForWeek(source, Monday.AddDays(offset)));
        Assert.Equal(source.DayNotes!.Skip(1).Take(7), snapshot.DayNotes);
        Assert.Equal([Monday.AddDays(-5), Monday.AddDays(5)], snapshot.MenstrualEpisodes!.Select(item => item.StartDate));
        CycleModel next = Assert.IsType<CycleModel>(DashboardCycleProjection.ForWeek(source, Monday.AddDays(7)));
        Assert.Equal("day 7", Assert.Single(next.DayNotes!).Notes);
        Assert.Equal(9, source.DayNotes!.Count);
    }

    [Fact]
    public void ForWeek_ExposesDatesButRemovesPrivateFieldsOutsideTheQuickEditor() {
        CycleModel source = CreateCycle();
        CycleModel snapshot = Assert.IsType<CycleModel>(DashboardCycleProjection.ForWeek(source, Monday));
        Assert.Null(snapshot.Notes);
        Assert.Empty(snapshot.Factors);
        Assert.Empty(snapshot.Consents!);
        Assert.Empty(snapshot.PredictionRevisions!);
        BleedingEntryModel bleeding = Assert.Single(snapshot.BleedingEntries);
        Assert.Null(bleeding.PainImpact);
        Assert.Null(bleeding.Notes);
        CycleSymptomEntryModel symptom = Assert.Single(snapshot.Symptoms);
        Assert.Empty(symptom.Tags);
        Assert.Null(symptom.Note);
        FertilitySignalModel signal = Assert.Single(snapshot.FertilitySignals);
        Assert.Equal(Monday, signal.Date);
        Assert.Null(signal.BasalBodyTemperatureCelsius);
        Assert.Null(signal.CervicalFluid);
        Assert.Null(signal.OvulationTestResult);
        Assert.Null(signal.HadSex);
        Assert.Null(signal.Notes);
        Assert.Equal("private", source.FertilitySignals.First().Notes);
        Assert.Equal(Monday.AddDays(20), snapshot.Predictions!.NextPeriodStartFrom);
        Assert.Null(snapshot.Predictions.OvulationFrom);
    }

    private static CycleModel CreateCycle() {
        var profile = Guid.NewGuid();
        var signal = new FertilitySignalModel(Guid.NewGuid(), profile, Monday, 36.4, OvulationTestResult.Positive, "private", HadSex: true, Notes: "private");
        return new CycleModel(profile, Guid.NewGuid(), Mode: default, Confidence: default, Monday.AddDays(-60), 28, 5, 14,
            IsRegular: true, IsOnboardingComplete: true, ShowFertilityEstimates: true, DiscreetNotifications: true, Notes: "private",
            BleedingEntries: [new BleedingEntryModel(Guid.NewGuid(), profile, Monday, Type: default, Flow: default, 5, "private")],
            Symptoms: [new CycleSymptomEntryModel(Guid.NewGuid(), profile, Monday, Category: default, 4, ["private"], "private")],
            Factors: [new CycleFactorModel(Guid.NewGuid(), profile, Type: default, Monday, EndDate: null, Notes: "private")],
            FertilitySignals: [signal, signal with { Date = Monday.AddDays(7) }],
            Predictions: new CyclePredictionsModel(Monday.AddDays(20), Monday.AddDays(24), Monday, Monday, PmsWindowStart: null, PmsWindowEnd: null,
                "low", "", "", "", 1, 1, 0, [], "v1"),
            MenstrualEpisodes: [.. new[] { -33, -5, 5, 21 }.Select(offset =>
                new MenstrualEpisodeModel(Guid.NewGuid(), profile, Monday.AddDays(offset), EndDate: null, MenstrualEpisodeStatus.Confirmed, ExcludedFromPredictions: false))],
            DayNotes: [.. Enumerable.Range(-1, 9).Select(offset => new CycleDayNoteModel(Guid.NewGuid(), profile, Monday.AddDays(offset), FormattableString.Invariant($"day {offset}")))]);
    }
}
