using FoodDiary.Modules.Tdee.Application.Common;
using FoodDiary.Modules.Tdee.Contracts.Models;
using FoodDiary.Modules.Exercises.Contracts.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;

namespace FoodDiary.Modules.Tdee.Application.Services;

public static class TdeeCalculator {
    private const double KcalPerKgBodyWeight = 7700.0;
    internal const int MinDaysForAdaptive = 14;
    internal const int MinWeightEntries = 3;
    private const double MaxReasonableTdee = 6000.0;
    private const double MinReasonableTdee = 800.0;
    private const double EmaAlpha = 0.1;

    public static AdaptiveTdeeResult CalculateAdaptive(
        IReadOnlyList<WeightEntryModel> weightEntries,
        IReadOnlyDictionary<DateTime, double> dailyCalories,
        int periodDays,
        IReadOnlyList<ExerciseEntryModel>? exerciseEntries = null) {
        return CalculateFromMeasurements(
            [.. weightEntries.OrderBy(entry => entry.Date).Select(entry => new TdeeWeightSample(entry.Date, entry.WeightKg))],
            dailyCalories,
            periodDays,
            exerciseEntries?.Sum(entry => entry.CaloriesBurned) ?? 0d);
    }

    internal static bool HasSufficientData(
        IReadOnlyList<TdeeWeightSample> sortedWeights,
        int daysWithCalories,
        int periodDays) =>
        sortedWeights.Count >= MinWeightEntries && periodDays >= MinDaysForAdaptive &&
        daysWithCalories >= MinDaysForAdaptive &&
        (sortedWeights[^1].Date - sortedWeights[0].Date).TotalDays >= MinDaysForAdaptive;

    internal static AdaptiveTdeeResult CalculateFromMeasurements(
        IReadOnlyList<TdeeWeightSample> sortedWeights,
        IReadOnlyDictionary<DateTime, double> dailyCalories,
        int periodDays,
        double totalExerciseCalories) {
        int daysWithCalories = dailyCalories.Count;
        if (!HasSufficientData(sortedWeights, daysWithCalories, periodDays)) {
            return AdaptiveTdeeResult.InsufficientData.Instance;
        }

        double avgDailyIntake = dailyCalories.Values.Average();
        double avgDailyExercise = totalExerciseCalories / daysWithCalories;

        double smoothedStart = GetEmaWeight(sortedWeights, fromStart: true);
        double smoothedEnd = GetEmaWeight(sortedWeights, fromStart: false);

        DateTime firstDate = sortedWeights[0].Date;
        DateTime lastDate = sortedWeights[^1].Date;
        double actualDays = (lastDate - firstDate).TotalDays;

        double weightChange = smoothedEnd - smoothedStart;
        double weightChangePerDay = weightChange / actualDays;
        double caloriesFromWeightChange = weightChangePerDay * KcalPerKgBodyWeight;

        // TDEE = average food intake + average exercise burn - caloric surplus from weight change
        double adaptiveTdee = avgDailyIntake + avgDailyExercise - caloriesFromWeightChange;

        if (adaptiveTdee is < MinReasonableTdee or > MaxReasonableTdee) {
            return AdaptiveTdeeResult.InsufficientData.Instance;
        }

        TdeeConfidence confidence = DetermineConfidence(sortedWeights.Count, daysWithCalories, actualDays);
        double weightTrendPerWeek = Math.Round(weightChangePerDay * 7, 2, MidpointRounding.ToEven);

        return new AdaptiveTdeeResult.Calculated(
            Math.Round(adaptiveTdee, 0, MidpointRounding.ToEven),
            confidence,
            daysWithCalories,
            weightTrendPerWeek);
    }

    public static double? SuggestCalorieTargetForProfile(
        EstimatedDailyEnergyKcal tdee, CalculationMeasuredWeight? currentWeight, CalculationDesiredWeight? desiredWeight) {
        ArgumentNullException.ThrowIfNull(tdee);
        return SuggestCalorieTarget(tdee.Value, currentWeight?.Value, desiredWeight?.Value);
    }

    public static string? GetGoalAdjustmentHintForProfile(
        EstimatedDailyEnergyKcal? tdee, DailyCalorieTargetKcal? target,
        CalculationMeasuredWeight? currentWeight, CalculationDesiredWeight? desiredWeight) =>
        GetGoalAdjustmentHint(tdee?.Value, target?.Value, currentWeight?.Value, desiredWeight?.Value);

    public static double? SuggestCalorieTarget(
        double adaptiveTdee,
        double? currentWeight,
        double? desiredWeight) {
        if (currentWeight is null || desiredWeight is null) {
            return Math.Round(adaptiveTdee, 0, MidpointRounding.ToEven);
        }

        double deficit = 0.0; // maintain
        if (currentWeight > desiredWeight) {
            deficit = -500.0; // lose ~0.45 kg/week
        } else if (currentWeight < desiredWeight) {
            deficit = 300.0; // gain ~0.27 kg/week (lean bulk)
        }

        double target = adaptiveTdee + deficit;
        return Math.Round(Math.Max(target, 1200.0), 0, MidpointRounding.ToEven);
    }

    public static string? GetGoalAdjustmentHint(
        double? adaptiveTdee,
        double? currentTarget,
        double? currentWeight,
        double? desiredWeight) {
        if (adaptiveTdee is null || currentTarget is null || currentTarget <= 0) {
            return null;
        }

        double diff = currentTarget.Value - adaptiveTdee.Value;
        bool isLosing = currentWeight > desiredWeight;
        bool isGaining = currentWeight < desiredWeight;

        return (diff, isLosing, isGaining) switch {
            ( < -700, true, _) => "hint.deficit_too_aggressive",
            ( < -300, true, _) => "hint.deficit_moderate",
            ( >= -300 and <= 300, _, _) when !isLosing && !isGaining => "hint.maintenance_on_track",
            ( >= -300 and <= 0, true, _) => "hint.deficit_mild",
            ( > 0, true, _) => "hint.surplus_while_losing_goal",
            ( > 500, _, true) => "hint.surplus_too_aggressive",
            ( >= 100 and <= 500, _, true) => "hint.surplus_moderate",
            _ => "hint.review_goals",
        };
    }

    /// <summary>
    /// Exponential Moving Average weight smoothing.
    /// When fromStart=true, runs EMA forward and returns the value at the midpoint.
    /// When fromStart=false, runs EMA backward (from end) and returns the value at the midpoint.
    /// This gives a smoothed estimate of weight at the beginning and end of the period.
    /// </summary>
    private static double GetEmaWeight(IReadOnlyList<TdeeWeightSample> sorted, bool fromStart) {
        // Keep distinct endpoints even at the minimum of three measurements.
        int half = sorted.Count / 2;
        if (fromStart) {
            double ema = sorted[0].WeightKg;
            for (int i = 1; i <= half; i++) {
                ema = (EmaAlpha * sorted[i].WeightKg) + ((1 - EmaAlpha) * ema);
            }

            return ema;
        } else {
            double ema = sorted[^1].WeightKg;
            for (int i = sorted.Count - 2; i >= sorted.Count - 1 - half; i--) {
                ema = (EmaAlpha * sorted[i].WeightKg) + ((1 - EmaAlpha) * ema);
            }

            return ema;
        }
    }

    private static TdeeConfidence DetermineConfidence(
        int weightEntryCount,
        int daysWithCalories,
        double actualDays) {
        return weightEntryCount switch {
            >= 10 when daysWithCalories >= 25 && actualDays >= 28 => TdeeConfidence.High,
            >= 5 when daysWithCalories >= 18 && actualDays >= 21 => TdeeConfidence.Medium,
            _ => TdeeConfidence.Low,
        };
    }
}
