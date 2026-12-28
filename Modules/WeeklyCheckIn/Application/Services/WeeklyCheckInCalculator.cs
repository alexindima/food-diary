using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

public static class WeeklyCheckInCalculator {
    public static WeekSummaryModel BuildSummary(
        LocalDayIntervals period,
        TimeZoneInfo timeZone,
        IReadOnlyList<MealNutritionStatisticsBucket> nutritionBuckets,
        IReadOnlyList<WeightEntryModel> weights,
        IReadOnlyList<WaistEntryModel> waists,
        IReadOnlyDictionary<DateOnly, long> hydration) {
        IReadOnlyList<WeekDayModel> days = BuildDays(period.FirstDate, timeZone, nutritionBuckets);
        int daysLogged = days.Count(static day => day.HasMeals);
        double calories = nutritionBuckets.Sum(static bucket => bucket.TotalCalories);
        double proteins = nutritionBuckets.Sum(static bucket => bucket.TotalProteins);
        double fats = nutritionBuckets.Sum(static bucket => bucket.TotalFats);
        double carbs = nutritionBuckets.Sum(static bucket => bucket.TotalCarbs);
        int totalHydration = checked((int)hydration.Values.Sum());
        int hydrationDays = hydration.Values.Count(static amount => amount > 0);

        return new WeekSummaryModel(
            Math.Round(calories, 1, MidpointRounding.ToEven),
            Math.Round(calories / period.Count, 1, MidpointRounding.ToEven),
            Math.Round(proteins / period.Count, 1, MidpointRounding.ToEven),
            Math.Round(fats / period.Count, 1, MidpointRounding.ToEven),
            Math.Round(carbs / period.Count, 1, MidpointRounding.ToEven),
            days.Sum(static day => day.MealCount),
            daysLogged,
            weights.Count > 1 ? weights.MinBy(static entry => entry.Date)?.WeightKg : null,
            weights.MaxBy(static entry => entry.Date)?.WeightKg,
            waists.Count > 1 ? waists.MinBy(static entry => entry.Date)?.CircumferenceCm : null,
            waists.MaxBy(static entry => entry.Date)?.CircumferenceCm,
            totalHydration,
            totalHydration / period.Count) {
            AvgLoggedCalories = LoggedAverage(calories),
            AvgLoggedProteins = LoggedAverage(proteins),
            AvgLoggedFats = LoggedAverage(fats),
            AvgLoggedCarbs = LoggedAverage(carbs),
            AvgLoggedHydrationMl = hydrationDays > 0 ? (int)Math.Round((double)totalHydration / hydrationDays, MidpointRounding.ToEven) : null,
            HydrationDaysLogged = hydrationDays,
            Days = days,
        };

        double? LoggedAverage(double total) => daysLogged > 0 ? Math.Round(total / daysLogged, 1, MidpointRounding.ToEven) : null;
    }

    private static IReadOnlyList<WeekDayModel> BuildDays(
        DateOnly monday,
        TimeZoneInfo timeZone,
        IReadOnlyList<MealNutritionStatisticsBucket> nutritionBuckets) {
        // Key by local date rather than array position. A missing or skipped date
        // must not move the remaining columns, even across daylight saving changes.
        ILookup<DateOnly, MealNutritionStatisticsBucket> byDate =
            nutritionBuckets.ToLookup(bucket => LocalCalendar.DateAt(bucket.DateFrom, timeZone));
        return [.. Enumerable.Range(0, 7).Select(offset => {
            DateOnly date = monday.AddDays(offset);
            IEnumerable<MealNutritionStatisticsBucket> items = byDate[date];
            return new WeekDayModel(
                date,
                items.Sum(static bucket => bucket.MealCount),
                items.Sum(static bucket => bucket.TotalCalories),
                items.Sum(static bucket => bucket.BreakfastCalories),
                items.Sum(static bucket => bucket.LunchCalories),
                items.Sum(static bucket => bucket.DinnerCalories),
                items.Sum(static bucket => bucket.SnackCalories),
                items.Sum(static bucket => bucket.OtherCalories));
        })];
    }

    public static WeekTrendModel BuildTrends(WeekSummaryModel thisWeek, WeekSummaryModel lastWeek) {
        return new WeekTrendModel(
            CalorieChange: Change(thisWeek.AvgLoggedCalories, lastWeek.AvgLoggedCalories),
            ProteinChange: Change(thisWeek.AvgLoggedProteins, lastWeek.AvgLoggedProteins),
            FatChange: Change(thisWeek.AvgLoggedFats, lastWeek.AvgLoggedFats),
            CarbChange: Change(thisWeek.AvgLoggedCarbs, lastWeek.AvgLoggedCarbs),
            WeightChange: thisWeek.WeightEnd.HasValue && lastWeek.WeightEnd.HasValue
                ? Math.Round(thisWeek.WeightEnd.Value - lastWeek.WeightEnd.Value, 2, MidpointRounding.ToEven) : null,
            WaistChange: thisWeek.WaistEnd.HasValue && lastWeek.WaistEnd.HasValue
                ? Math.Round(thisWeek.WaistEnd.Value - lastWeek.WaistEnd.Value, 2, MidpointRounding.ToEven) : null,
            HydrationChange: thisWeek.AvgLoggedHydrationMl - lastWeek.AvgLoggedHydrationMl ?? 0,
            MealsLoggedChange: thisWeek.MealsLogged - lastWeek.MealsLogged);

        static double Change(double? current, double? previous) =>
            current - previous is { } delta ? Math.Round(delta, 1, MidpointRounding.ToEven) : 0;
    }

    public static IReadOnlyList<string> GenerateSuggestions(
        WeekSummaryModel thisWeek,
        WeekTrendModel trends,
        double? dailyCalorieTarget) {
        var suggestions = new List<string>();

        if (thisWeek.DaysLogged < 5) {
            suggestions.Add("suggestion.log_more_days");
        }

        if (dailyCalorieTarget is > 0 && thisWeek.AvgLoggedCalories is { } calories) {
            switch (calories / dailyCalorieTarget.Value) {
                case > 1.15:
                    suggestions.Add("suggestion.over_calorie_goal");
                    break;
                case < 0.85 when thisWeek.DaysLogged >= 3:
                    suggestions.Add("suggestion.under_calorie_goal");
                    break;
                case >= 0.85 and <= 1.15 when thisWeek.DaysLogged >= 5:
                    suggestions.Add("suggestion.on_track");
                    break;
            }
        }

        if (trends.WeightChange.HasValue && trends.WeightChange > 0.5) {
            suggestions.Add("suggestion.weight_increasing");
        } else if (trends.WeightChange.HasValue && trends.WeightChange < -0.5) {
            suggestions.Add("suggestion.weight_decreasing");
        }

        if (thisWeek.AvgLoggedHydrationMl is > 0 and < 1500) {
            suggestions.Add("suggestion.drink_more_water");
        }

        if (thisWeek.AvgLoggedProteins is > 0 and < 50) {
            suggestions.Add("suggestion.low_protein");
        }

        if (suggestions.Count == 0) {
            suggestions.Add("suggestion.keep_going");
        }

        return suggestions;
    }
}
