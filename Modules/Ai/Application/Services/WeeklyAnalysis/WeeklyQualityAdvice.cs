using System.Text.Json;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;

internal static class WeeklyQualityAdvice {
    public static object[]? Render(JsonElement quality, WeeklyDiary diary) {
        if (quality.ValueKind != JsonValueKind.Array || quality.GetArrayLength() > 2 || diary.Locale is not ("ru" or "en")) {
            return null;
        }

        var result = new List<object>();
        var cited = new HashSet<string>(StringComparer.Ordinal);
        var meals = new HashSet<(int Day, int Meal)>();
        foreach (JsonElement idea in quality.EnumerateArray()) {
            if (idea.ValueKind != JsonValueKind.Object || idea.GetPropertyCount() != 6 ||
                !idea.TryGetProperty("factId", out JsonElement id) || id.ValueKind != JsonValueKind.String ||
                diary.Facts.FirstOrDefault(f => id.ValueEquals(f.Id)) is not { Period: "current" } fact ||
                !cited.Add(fact.Id) || !Position(idea, "day", out int number) ||
                !Position(idea, "meal", out int mealIndex) || !Position(idea, "food", out int foodIndex) ||
                !meals.Add((number, mealIndex)) ||
                diary.Days.FirstOrDefault(day => day.Number == number) is not { Partial: false } day ||
                mealIndex > day.Meals.Count) {
                return null;
            }

            WeeklyMeal meal = day.Meals[mealIndex - 1];
            if (foodIndex > meal.Foods.Count || !fact.Days.Contains(day.Number) ||
                !idea.TryGetProperty("method", out JsonElement method) || method.ValueKind != JsonValueKind.String ||
                !idea.TryGetProperty("additions", out JsonElement keys)) {
                return null;
            }
            string food = meal.Foods[foodIndex - 1].Name.Trim();
            if (!WeeklyDiaryContent.SafeLabel(food) || !Supports(diary, fact, meal, food) ||
                WeeklyFoodAddition.Select(keys, meal, fact, food, method.GetString()!) is not { } additions) {
                return null;
            }
            result.Add(WeeklyQualityText.Describe(diary, fact, day, meal, food, method.GetString()!, additions));
        }
        return [.. result];
    }

    private static bool Position(JsonElement idea, string property, out int position) {
        position = 0;
        return idea.TryGetProperty(property, out JsonElement value) && value.ValueKind == JsonValueKind.Number &&
            value.TryGetInt32(out position) && position > 0;
    }

    private static bool Supports(WeeklyDiary diary, WeeklyFact fact, WeeklyMeal meal, string food) {
        if (fact.Kind is "repeated_food") {
            return string.Equals(fact.Subject, food, StringComparison.OrdinalIgnoreCase) && fact.Days.Length >= 2 &&
                fact.Days.Distinct().Count() == fact.Days.Length &&
                diary.Days.Count(day => fact.Days.Contains(day.Number) && day.Meals.Any(m =>
                    m.Foods.Any(item => string.Equals(item.Name.Trim(), food, StringComparison.OrdinalIgnoreCase)))) == fact.Days.Length;
        }
        if (diary.Limited) {
            return false;
        }
        if (fact.Kind is "meal_count") {
            return meal.Type is not null && string.Equals(meal.Type, fact.Subject, StringComparison.Ordinal);
        }
        if (fact.Days.Length < 4 || fact.Reference is not > 0 || !double.IsFinite(fact.Reference.Value) ||
            !double.IsFinite(fact.Value) || fact.Value < 0 || fact.Days.Distinct().Count() != fact.Days.Length ||
            diary.Days.Count(d => !d.Partial && fact.Days.Contains(d.Number)) != fact.Days.Length) {
            return false;
        }

        return fact.Kind switch {
            "daily_goal" => fact.Metric is "protein_g" or "fiber_g" && fact.Value < fact.Reference &&
                WeeklyDiaryContent.GoalCoverage(diary, fact) is not null,
            "micronutrient" => fact.Metric switch {
                "sodium_mg" => fact.Value > fact.Reference,
                "vitamin_c_mg" or "vitamin_b12_ug" or "calcium_mg" or "iron_mg" or "magnesium_mg" or "potassium_mg"
                    => fact.Value < fact.Reference,
                _ => false,
            },
            _ => false,
        };
    }
}
