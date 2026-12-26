using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Cycles.Application.Abstractions.Models;
using FoodDiary.Modules.Cycles.Contracts.Models;
using FoodDiary.Modules.Cycles.Application.Services;
using FoodDiary.Modules.Cycles.Domain.Contracts.Enums;
using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.Cycles.Application.Queries.GetCycleNutritionSummary;

internal static class CycleNutritionSummaryCalculator {
    private const int MinimumComparableCycles = 3;
    private const int MinimumDaysPerGroup = 2;
    private const string AlgorithmVersion = "nutrition-v2.1";

    public static CycleNutritionSummaryModel BuildSummary(
        CycleProfileReadModel profile,
        IReadOnlyCollection<MealNutritionStatisticsBucket> nutritionBuckets,
        DateOnly dateFrom,
        DateOnly dateTo,
        TimeZoneInfo? timeZone = null) {
        IReadOnlyDictionary<DateOnly, MealNutritionStatisticsBucket> nutritionByDate = nutritionBuckets
            .Where(static bucket => bucket.TotalCalories > 0 || bucket.TotalFiber > 0)
            .GroupBy(bucket => timeZone is null ? DateOnly.FromDateTime(bucket.DateFrom) : LocalCalendar.DateAt(bucket.DateFrom, timeZone))
            .ToDictionary(static group => group.Key, static group => group.Last());
        CycleDay[][] cycles = BuildCompletedCycles(profile, nutritionByDate, dateFrom, dateTo);
        CycleDay[] days = [.. cycles.SelectMany(static cycle => cycle)];
        CycleNutritionAggregate[] comparable = [
            .. cycles.Select(static cycle => new CycleNutritionAggregate(
                    [.. cycle.Where(static day => day.IsBleeding == true && day.Meal is not null)],
                    [.. cycle.Where(static day => day.IsBleeding == false && day.Meal is not null)]))
                .Where(static cycle => cycle.Bleeding.Length >= MinimumDaysPerGroup && cycle.NonBleeding.Length >= MinimumDaysPerGroup),
        ];
        int completedCycles = cycles.Length;
        bool hasEnoughData = comparable.Length >= MinimumComparableCycles;
        string sufficiency = (hasEnoughData, completedCycles) switch {
            (true, _) => "Established",
            (false, > 0) => "Limited",
            _ => "Insufficient",
        };
        IReadOnlyCollection<string> reasonCodes = hasEnoughData
            ? ["per_cycle_comparison_available", "association_not_causation"]
            : ["at_least_three_comparable_cycles_required", "association_not_causation"];

        return new CycleNutritionSummaryModel(
            dateFrom,
            dateTo,
            days.Count(static day => day.HasLog),
            days.Count(static day => day.Meal is not null),
            days.Count(static day => day.IsBleeding == true),
            Average(comparable, static cycle => cycle.Bleeding.Average(static day => day.Meal!.TotalCalories)),
            Average(comparable, static cycle => cycle.NonBleeding.Average(static day => day.Meal!.TotalCalories)),
            Average(comparable, static cycle => cycle.Bleeding.Average(static day => day.Meal!.TotalFiber)),
            Average(comparable, static cycle => cycle.NonBleeding.Average(static day => day.Meal!.TotalFiber)),
            Average(days.Where(static day => day.Meal is not null && day.PainImpact.HasValue), static day => day.PainImpact ?? 0),
            hasEnoughData,
            ConsentRequired: false,
            completedCycles,
            comparable.Length,
            sufficiency,
            reasonCodes,
            AlgorithmVersion);
    }

    private static CycleDay[][] BuildCompletedCycles(
        CycleProfileReadModel profile,
        IReadOnlyDictionary<DateOnly, MealNutritionStatisticsBucket> nutritionByDate,
        DateOnly dateFrom,
        DateOnly dateTo) {
        ILookup<DateOnly, BleedingEntryReadModel> entries = profile.BleedingEntries.ToLookup(static entry => entry.Date);
        HashSet<DateOnly> otherLogs = [.. profile.SymptomEntries.Select(static entry => entry.Date),
            .. (profile.DayNotes ?? []).Select(static note => note.Date)];
        if (profile.HasActiveConsent(CycleConsentPurpose.FertilitySignals)) {
            otherLogs.UnionWith(profile.FertilitySignals.Select(static signal => signal.Date));
        }

        // The query is bounded to a year. Classify only requested days within completed cycles.
        var cycles = new List<CycleDay[]>();
        foreach ((CycleHistory.CycleStart start, DateOnly next) in CycleHistory.Completed(CycleHistory.Resolve(profile))) {
            int first = Math.Max(start.Date.DayNumber, dateFrom.DayNumber);
            int last = Math.Min(next.DayNumber - 1, dateTo.DayNumber);
            if (first > last) {
                continue;
            }
            var days = new CycleDay[last - first + 1];
            for (int number = first; number <= last; number++) {
                var date = DateOnly.FromDayNumber(number);
                IEnumerable<BleedingEntryReadModel> logs = entries[date];
                bool? bleeding = ClassifyDay(start, date, logs);
                days[number - first] = new CycleDay(
                    bleeding == true || logs.Any() || otherLogs.Contains(date),
                    bleeding,
                    nutritionByDate.GetValueOrDefault(date),
                    logs.Select(static entry => entry.PainImpact).FirstOrDefault(static pain => pain.HasValue));
            }
            cycles.Add(days);
        }
        return [.. cycles];
    }

    private static bool? ClassifyDay(CycleHistory.CycleStart start, DateOnly date, IEnumerable<BleedingEntryReadModel> entries) {
        if (entries.Any(static entry => entry.Type == BleedingType.Bleeding && entry.Flow != CycleFlowLevel.None)) {
            return true;
        }
        if (entries.Any(static entry => entry.Type == BleedingType.Spotting)) {
            return null;
        }
        if (entries.Any(static entry => entry.Flow == CycleFlowLevel.None)) {
            return false;
        }
        if (date == start.Date) {
            return true;
        }
        // A meal or symptom alone says nothing about bleeding. Only a confirmed end
        // partitions the remaining days into known period and post-period groups.
        return start.ConfirmedEnd is { } end ? date <= end : null;
    }

    public static CycleNutritionSummaryModel CreateConsentRequiredSummary(DateOnly dateFrom, DateOnly dateTo) =>
        new(
            dateFrom,
            dateTo,
            LoggedCycleDays: 0,
            DaysWithMeals: 0,
            BleedingDays: 0,
            AverageCaloriesOnBleedingDays: 0,
            AverageCaloriesOnNonBleedingCycleDays: 0,
            AverageFiberOnBleedingDays: 0,
            AverageFiberOnNonBleedingCycleDays: 0,
            AveragePainImpactOnDaysWithMeals: 0,
            HasEnoughNutritionData: false,
            ConsentRequired: true,
            CompletedCyclesAnalyzed: 0,
            ComparableCycles: 0,
            DataSufficiency: "Unavailable",
            ReasonCodes: ["nutrition_consent_required"],
            AlgorithmVersion);

    private static double Average<T>(IEnumerable<T> items, Func<T, double> selector) {
        T[] values = [.. items];
        return values.Length == 0
            ? 0
            : Math.Round(values.Average(selector), 2, MidpointRounding.ToEven);
    }

    private sealed record CycleDay(bool HasLog, bool? IsBleeding, MealNutritionStatisticsBucket? Meal, int? PainImpact);

    private sealed record CycleNutritionAggregate(CycleDay[] Bleeding, CycleDay[] NonBleeding);
}
