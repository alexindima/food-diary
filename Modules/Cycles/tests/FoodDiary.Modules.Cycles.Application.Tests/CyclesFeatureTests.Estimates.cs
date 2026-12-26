using FoodDiary.Modules.Cycles.Application.Abstractions.Models;
using FoodDiary.Modules.Cycles.Application.Services;
using FoodDiary.Modules.Cycles.Contracts.Models;
using FoodDiary.Modules.Cycles.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Cycles.Application.Tests;

public partial class CyclesFeatureTests {
    [Fact]
    public async Task CyclePredictionService_ExcludedStartClosesPreviousIntervalWithoutDoublingIt() {
        DateOnly first = new(2026, 1, 1);
        var profile = CycleProfile.Create(UserId.New(), first);
        foreach (int offset in (int[])[0, 28, 56, 84, 112]) {
            DateOnly start = first.AddDays(offset);
            MenstrualEpisode episode = profile.ConfirmPeriodStart(start);
            profile.UpdateMenstrualEpisode(episode.Id, start, start.AddDays(4), excludedFromPredictions: offset == 56);
        }
        CycleProfileReadModel projection = Assert.IsType<CycleProfileReadModel>(
            await new InMemoryCycleRepository(profile).GetCurrentReadModelAsync(profile.UserId));
        DateOnly today = new(2026, 4, 23);
        CyclePredictionsModel[] results = [
            CyclePredictionService.CalculatePredictions(profile, today),
            CyclePredictionService.CalculatePredictions(projection, today),
        ];

        Assert.All(results, prediction => {
            Assert.Equal(new DateOnly(2026, 5, 19), prediction.NextPeriodStartFrom);
            Assert.Equal(new DateOnly(2026, 5, 23), prediction.NextPeriodStartTo);
            Assert.Equal(3, prediction.CompletedCycleCount);
            Assert.Equal(4, prediction.UsedEpisodeCount);
            Assert.Equal(1, prediction.ExcludedEpisodeCount);
            Assert.Null(prediction.PmsWindowStart);
            Assert.Null(prediction.PmsWindowEnd);
        });
    }

    [Fact]
    public void CyclePredictionService_ExclusionAtLatestStartDoesNotCarryOverThePreviousForecast() {
        DateOnly first = new(2026, 1, 1);
        var profile = CycleProfile.Create(UserId.New(), first);
        foreach (int offset in (int[])[0, 28, 56, 84]) {
            profile.ConfirmPeriodStart(first.AddDays(offset));
        }
        DateOnly latest = first.AddDays(112);
        MenstrualEpisode episode = profile.ConfirmPeriodStart(latest);
        profile.UpdateMenstrualEpisode(episode.Id, latest, endDate: null, excludedFromPredictions: true);

        CyclePredictionsModel before = CyclePredictionService.CalculatePredictions(profile, latest.AddDays(-1));
        CyclePredictionsModel now = CyclePredictionService.CalculatePredictions(profile, latest);

        Assert.Multiple(
            () => Assert.Equal(0, before.ExcludedEpisodeCount),
            () => Assert.NotNull(before.NextPeriodStartFrom),
            () => Assert.Equal(1, now.ExcludedEpisodeCount),
            () => Assert.Null(now.NextPeriodStartFrom),
            () => Assert.Null(now.NextPeriodStartTo));
    }

    [Fact]
    public void CyclePredictionService_CalibrationReplaysTheActualPercentileRange() {
        DateOnly start = new(2026, 1, 1);
        var profile = CycleProfile.Create(UserId.New(), start);
        profile.ConfirmPeriodStart(start);
        foreach (int days in (int[])[24, 28, 28, 28, 28, 28]) {
            start = start.AddDays(days);
            profile.ConfirmPeriodStart(start);
        }
        CyclePredictionsModel before = CyclePredictionService.CalculatePredictions(profile, start);
        DateOnly actual = new(2026, 7, 8);
        profile.ConfirmPeriodStart(actual);
        CyclePredictionsModel after = CyclePredictionService.CalculatePredictions(profile, actual);

        Assert.Multiple(
            () => Assert.Equal(new DateOnly(2026, 7, 10), before.NextPeriodStartFrom),
            () => Assert.Equal(new DateOnly(2026, 7, 14), before.NextPeriodStartTo),
            () => Assert.Equal(4, after.CalibrationSampleCount),
            () => Assert.Equal(75d, after.HistoricalCoveragePercent),
            () => Assert.Equal(1d, after.MeanAbsoluteErrorDays));
    }

    [Fact]
    public void CyclePredictionService_OnlyRecentAmbiguityPausesEstimatesAndPausedCyclesAreNotScored() {
        DateOnly first = new(2025, 1, 1);
        var profile = CycleProfile.Create(UserId.New(), first);
        profile.ConfirmPeriodStart(first);
        DateOnly start = first.AddDays(9);
        for (int i = 0; i <= 12; i++) {
            profile.ConfirmPeriodStart(start.AddDays(i * 28));
        }
        DateOnly latest = start.AddDays(12 * 28);
        CyclePredictionsModel paused = CyclePredictionService.CalculatePredictions(profile, latest.AddDays(-1));
        CyclePredictionsModel resumed = CyclePredictionService.CalculatePredictions(profile, latest);

        Assert.Multiple(
            () => Assert.Contains("ambiguous_episode_history", paused.ReasonCodes, StringComparer.Ordinal),
            () => Assert.Null(paused.NextPeriodStartFrom),
            () => Assert.Equal(latest.AddDays(26), resumed.NextPeriodStartFrom),
            () => Assert.Equal(latest.AddDays(30), resumed.NextPeriodStartTo),
            () => Assert.Equal(0, resumed.CalibrationSampleCount),
            () => Assert.Null(resumed.HistoricalCoveragePercent));
    }
}
