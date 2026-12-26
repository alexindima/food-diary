using FoodDiary.Modules.Cycles.Domain.ValueObjects;
using FoodDiary.Modules.Cycles.Domain.Entities;
using FoodDiary.Modules.Cycles.Domain.Contracts.Enums;
using FoodDiary.Modules.Cycles.Application.Abstractions.Models;
using FoodDiary.Modules.Cycles.Contracts.Models;

namespace FoodDiary.Modules.Cycles.Application.Services;

public static class CyclePredictionService {
    private const string AlgorithmVersion = "period-v2.2";
    private const int MinimumCompletedCycles = 3;
    private const int SparseHistoryMaximum = 5;
    private const int CenterHistoryLimit = 6;
    private const int VariabilityHistoryLimit = 12;
    private const int SparseHistoryBufferDays = 2;
    private const int LimitedConsistencySpreadDays = 9;
    private const int MinimumReliableCycleIntervalDays = 15;

    public static CyclePredictionsModel CalculatePredictions(CycleProfileReadModel profile, DateOnly? currentDate = null, TimeProvider? timeProvider = null) {
        ArgumentNullException.ThrowIfNull(profile);
        DateOnly today = currentDate ?? DateOnly.FromDateTime((timeProvider ?? TimeProvider.System).GetUtcNow().UtcDateTime);

        if (HasLimitedPredictionState(profile.ReproductiveState) || HasActivePredictionLimitingFactor(profile.Factors, today)) {
            return Limited(CalculateConfidence(profile, today), PredictionReasonCode.PredictionPausedByState, "Predictions are paused by the active tracking state.");
        }

        return CalculatePredictions(
            CalculateConfidence(profile, today),
            profile.ShowFertilityEstimates,
            CycleHistory.Resolve(profile),
            today);
    }

    public static CyclePredictionsModel CalculatePredictions(CycleProfile profile, DateOnly? currentDate = null, TimeProvider? timeProvider = null) {
        ArgumentNullException.ThrowIfNull(profile);
        DateOnly today = currentDate ?? DateOnly.FromDateTime((timeProvider ?? TimeProvider.System).GetUtcNow().UtcDateTime);

        if (HasLimitedPredictionState(profile.ReproductiveState) || HasActivePredictionLimitingFactor(profile.Factors, today)) {
            return Limited(profile.CalculateConfidence(today), PredictionReasonCode.PredictionPausedByState, "Predictions are paused by the active tracking state.");
        }

        return CalculatePredictions(
            profile.CalculateConfidence(today),
            profile.ShowFertilityEstimates,
            CycleHistory.Resolve(profile),
            today);
    }

    public static CycleConfidence CalculateConfidence(CycleProfileReadModel profile, DateOnly currentDate) =>
        CycleProfile.CalculateConfidence(profile.Mode, profile.IsRegular,
            profile.BleedingEntries.Count(entry => entry.Type == BleedingType.Bleeding),
            profile.Factors.Any(factor => factor.Type == CycleFactorType.HormonalContraception &&
                factor.StartDate <= currentDate && (factor.EndDate is null || factor.EndDate >= currentDate)));

    private static CyclePredictionsModel CalculatePredictions(
        CycleConfidence legacyConfidence,
        bool showFertilityEstimates,
        CycleHistory.CycleStart[] history,
        DateOnly currentDate) {
        // A dashboard date can precede the latest entry in the profile.
        CycleHistory.CycleStart[] starts = [.. history.Where(start => start.Date <= currentDate)];
        int excluded = starts.Count(static start => start.Excluded);
        int used = starts.Length - excluded;
        int[] cycleLengths = [.. CycleHistory.Completed(starts).Select(static interval =>
            interval.Next.DayNumber - interval.Start.Date.DayNumber)];
        EstimateRange? range = cycleLengths.Length == 0 ? null : Estimate(cycleLengths);
        if (cycleLengths.Length > 0 && range is null) {
            return Limited(
                legacyConfidence,
                PredictionReasonCode.AmbiguousEpisodeHistory,
                "Recent bleeding episodes are too close together to infer reliable cycle starts.",
                dataSufficiency: PredictionDataSufficiency.Insufficient,
                usedEpisodeCount: used,
                excludedEpisodeCount: excluded);
        }

        if (cycleLengths.Length < MinimumCompletedCycles || starts[^1].Excluded || range is not { } estimate) {
            return Limited(
                legacyConfidence,
                PredictionReasonCode.InsufficientCompletedCycles,
                "At least three completed cycle intervals and a current start included in predictions are needed.",
                cycleLengths.Length,
                PredictionDataSufficiency.Insufficient,
                used,
                excluded);
        }

        // Keep the original interval visible as expired until a new episode is recorded.
        DateOnly anchor = starts[^1].Date;
        DateOnly nextFrom = anchor.AddDays(estimate.Lower);
        DateOnly nextTo = anchor.AddDays(estimate.Upper);
        PredictionPatternConsistency consistency = estimate.Spread > LimitedConsistencySpreadDays ? PredictionPatternConsistency.Limited : PredictionPatternConsistency.Consistent;
        PredictionDataSufficiency sufficiency = cycleLengths.Length <= SparseHistoryMaximum ? PredictionDataSufficiency.Limited : PredictionDataSufficiency.Established;
        IReadOnlyCollection<PredictionReasonCode> reasonCodes = showFertilityEstimates
            ? [PredictionReasonCode.EstimatedFromCompletedCycles, PredictionReasonCode.FertilityEstimateNotAvailableInV2]
            : [PredictionReasonCode.EstimatedFromCompletedCycles];
        CalibrationMetrics calibration = CalculateCalibration(cycleLengths);

        return new CyclePredictionsModel(
            nextFrom,
            nextTo,
            OvulationFrom: null,
            OvulationTo: null,
            PmsWindowStart: null,
            PmsWindowEnd: null,
            legacyConfidence.ToString(),
            "Estimated range based on recent completed cycle intervals.",
            sufficiency.Code,
            consistency.Code,
            cycleLengths.Length,
            used,
            excluded,
            reasonCodes.Select(reason => reason.Code).ToArray(),
            AlgorithmVersion,
            calibration.SampleCount,
            calibration.CoveragePercent,
            calibration.MeanAbsoluteErrorDays);
    }

    private static EstimateRange? Estimate(ReadOnlySpan<int> intervals) {
        int[] recent = intervals[^Math.Min(intervals.Length, VariabilityHistoryLimit)..].ToArray();
        Array.Sort(recent);
        if (recent[0] < MinimumReliableCycleIntervalDays) {
            return null;
        }
        int[] centerHistory = intervals[^Math.Min(intervals.Length, CenterHistoryLimit)..].ToArray();
        Array.Sort(centerHistory);
        int center = Median(centerHistory);
        (int lower, int upper) = intervals.Length <= SparseHistoryMaximum
            ? (recent[0] - SparseHistoryBufferDays, recent[^1] + SparseHistoryBufferDays)
            : (Percentile(recent, 0.1, roundUp: false), Percentile(recent, 0.9, roundUp: true));
        return new EstimateRange(
            center,
            Math.Min(lower, center - SparseHistoryBufferDays),
            Math.Max(upper, center + SparseHistoryBufferDays),
            recent[^1] - recent[0]);
    }

    private static int Median(IReadOnlyList<int> sortedValues) {
        int middle = sortedValues.Count / 2;
        return sortedValues.Count % 2 == 0
            ? (int)Math.Round((sortedValues[middle - 1] + sortedValues[middle]) / 2d, MidpointRounding.AwayFromZero)
            : sortedValues[middle];
    }

    private static int Percentile(IReadOnlyList<int> sortedValues, double percentile, bool roundUp) {
        double index = (sortedValues.Count - 1) * percentile;
        int lowerIndex = (int)Math.Floor(index);
        int upperIndex = (int)Math.Ceiling(index);
        double value = sortedValues[lowerIndex] + ((index - lowerIndex) * (sortedValues[upperIndex] - sortedValues[lowerIndex]));
        return roundUp ? (int)Math.Ceiling(value) : (int)Math.Floor(value);
    }

    private static CalibrationMetrics CalculateCalibration(int[] cycleLengths) {
        int samples = 0;
        long totalError = 0;
        int covered = 0;
        for (int target = MinimumCompletedCycles; target < cycleLengths.Length; target++) {
            // Replay the same estimate with just the information available before this cycle ended.
            if (Estimate(cycleLengths.AsSpan(0, target)) is not { } estimate) {
                continue;
            }
            int actual = cycleLengths[target];
            samples++;
            totalError += Math.Abs(actual - estimate.Center);
            if (actual >= estimate.Lower && actual <= estimate.Upper) {
                covered++;
            }
        }

        return new CalibrationMetrics(
            samples,
            samples == 0 ? null : Math.Round(covered * 100d / samples, 1, MidpointRounding.AwayFromZero),
            samples == 0 ? null : Math.Round((double)totalError / samples, 1, MidpointRounding.AwayFromZero));
    }

    private static CyclePredictionsModel Limited(
        CycleConfidence confidence,
        PredictionReasonCode reasonCode,
        string rationale,
        int completedCycleCount = 0,
        PredictionDataSufficiency? dataSufficiency = null,
        int usedEpisodeCount = 0,
        int excludedEpisodeCount = 0) =>
        new(
            NextPeriodStartFrom: null,
            NextPeriodStartTo: null,
            OvulationFrom: null,
            OvulationTo: null,
            PmsWindowStart: null,
            PmsWindowEnd: null,
            confidence.ToString(),
            rationale,
            (dataSufficiency ?? PredictionDataSufficiency.Unavailable).Code,
            PredictionPatternConsistency.Unavailable.Code,
            completedCycleCount,
            usedEpisodeCount,
            excludedEpisodeCount,
            [reasonCode.Code],
            AlgorithmVersion);

    private sealed record EstimateRange(int Center, int Lower, int Upper, int Spread);

    private sealed record CalibrationMetrics(
        int SampleCount,
        double? CoveragePercent,
        double? MeanAbsoluteErrorDays);

    private static bool HasLimitedPredictionState(CycleReproductiveState state) =>
        state is CycleReproductiveState.Pregnancy
            or CycleReproductiveState.Postpartum
            or CycleReproductiveState.Lactation
            or CycleReproductiveState.Perimenopause
            or CycleReproductiveState.NoPeriod;

    private static bool HasActivePredictionLimitingFactor(IEnumerable<CycleFactor> factors, DateOnly currentDate) =>
        factors.Any(factor =>
            factor.StartDate <= currentDate &&
            (factor.EndDate is null || factor.EndDate >= currentDate) &&
            factor.Type is CycleFactorType.Pregnancy
                or CycleFactorType.Lactation
                or CycleFactorType.HormonalContraception
                or CycleFactorType.Postpartum
                or CycleFactorType.NoPeriod);

    private static bool HasActivePredictionLimitingFactor(IEnumerable<CycleFactorReadModel> factors, DateOnly currentDate) =>
        factors.Any(factor =>
            factor.StartDate <= currentDate &&
            (factor.EndDate is null || factor.EndDate >= currentDate) &&
            factor.Type is CycleFactorType.Pregnancy
                or CycleFactorType.Lactation
                or CycleFactorType.HormonalContraception
                or CycleFactorType.Postpartum
                or CycleFactorType.NoPeriod);
}
