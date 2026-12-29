using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Usda.Application.Abstractions.Common;
using FoodDiary.Modules.Usda.Contracts.Common;
using FoodDiary.Modules.Usda.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Usda.Application;

public sealed class WeeklyMicronutrientReader(
    IUsdaMealNutritionReadService meals, IUsdaFoodReadModelRepository catalog) : IWeeklyMicronutrientReader {
    // The weekly snapshot admits 400 food items plus at most 100 meals without saved items.
    private const int MaxRows = 500;
    private static readonly Dictionary<int, string> Metrics = new() {
        [1162] = "vitamin_c_mg",
        [1087] = "calcium_mg",
        [1089] = "iron_mg",
        [1093] = "sodium_mg",
        [1092] = "potassium_mg",
        [1090] = "magnesium_mg",
        [1178] = "vitamin_b12_ug",
    };

    public async Task<IReadOnlyList<WeeklyMicronutrientDay>> ReadAsync(UserId owner, DateTime startUtc, DateTime endUtc,
        TimeZoneInfo zone, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        if (startUtc.Kind != DateTimeKind.Utc || endUtc.Kind != DateTimeKind.Utc ||
            endUtc <= startUtc || endUtc - startUtc > TimeSpan.FromDays(8)) {
            throw new ArgumentException("Expected a bounded UTC analysis period.", nameof(endUtc));
        }

        IReadOnlyList<UsdaWeeklyPortion> portions = await meals.GetWeeklyPortionsAsync(
            owner, startUtc, endUtc, MaxRows + 1, cancellationToken);
        if (portions.Count is 0 or > MaxRows) {
            return [];
        }
        IGrouping<DateOnly, UsdaWeeklyPortion>[] days = [.. portions.GroupBy(p => LocalCalendar.DateAt(p.AtUtc, zone))
            .Where(day => LocalCalendar.StartOfDayUtc(day.Key, zone) >= startUtc &&
                LocalCalendar.StartOfDayUtc(day.Key.AddDays(1), zone) <= endUtc &&
                day.All(p => p.FdcId > 0 && p.Grams > 0 && double.IsFinite(p.Grams)))
            .OrderBy(day => day.Key)];
        if (days.Length == 0) {
            return [];
        }

        int[] ids = [.. days.SelectMany(day => day).Select(p => p.FdcId!.Value).Distinct()];
        IReadOnlyList<UsdaWeeklyNutrient> values = await catalog.GetWeeklyNutrientsAsync(ids, [.. Metrics.Keys], cancellationToken);
        var nutrients = values.ToDictionary(value => (value.FdcId, value.NutrientId));
        var result = new List<WeeklyMicronutrientDay>();
        foreach (IGrouping<DateOnly, UsdaWeeklyPortion> day in days) {
            foreach ((int nutrientId, string metric) in Metrics) {
                if (CalculateDay(day, nutrientId, metric, nutrients) is { } total) {
                    result.Add(total);
                }
            }
        }
        return result;
    }

    private static WeeklyMicronutrientDay? CalculateDay(IGrouping<DateOnly, UsdaWeeklyPortion> day, int nutrientId,
        string metric, Dictionary<(int, int), UsdaWeeklyNutrient> nutrients) {
        double total = 0;
        double? reference = null;
        foreach (UsdaWeeklyPortion portion in day) {
            if (!nutrients.TryGetValue((portion.FdcId!.Value, nutrientId), out UsdaWeeklyNutrient? value) ||
                !IsUsable(value) || (reference.HasValue && reference.Value != value.Reference)) {
                return null;
            }
            reference = value.Reference;
            total += value.PerHundredGrams * portion.Grams / 100;
        }
        return reference.HasValue && double.IsFinite(total) ? new WeeklyMicronutrientDay(day.Key, metric, total, reference.Value) : null;
    }

    private static bool IsUsable(UsdaWeeklyNutrient value) =>
        double.IsFinite(value.PerHundredGrams) && value.PerHundredGrams >= 0 &&
        double.IsFinite(value.Reference) && value.Reference > 0 &&
        MatchesUnit(value.NutrientId, value.Unit) && MatchesUnit(value.NutrientId, value.ReferenceUnit);

    private static bool MatchesUnit(int nutrientId, string unit) =>
        nutrientId == 1178 ? unit.ToUpperInvariant() is "UG" or "MCG" or "ΜG" : string.Equals(unit, "mg", StringComparison.OrdinalIgnoreCase);
}
