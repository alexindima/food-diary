using System.Security.Cryptography;
using System.Text.Json;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;

namespace FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;

// Hash the saved plan, including private recipe references, before filtering the response.
// Visibility matters: a recipe restored since the editor opened was never offered
// for deletion. Recipe names and calculated nutrition are independent of the plan.
public static class CatalogMealPlanRevision {
    public static bool IsValid(string? revision) =>
        revision is { Length: 64 } && revision.All(static c => c is >= '0' and <= '9' or >= 'a' and <= 'f');

    public static string Compute(MealPlan plan) {
        ArgumentNullException.ThrowIfNull(plan);
        return Hash(plan.Id.Value, plan.Name, plan.Description, plan.DietType.ToString(), plan.DurationDays,
            plan.TargetCaloriesPerDay, plan.IsCurated, plan.Days.Select(day => new Day(day.Id.Value, day.DayNumber,
                day.Meals.Select(meal => new Meal(meal.Id.Value, meal.MealType.ToString(), meal.RecipeId.Value, meal.Servings, Accessible: true)))));
    }

    public static string Compute(MealPlanReadModel plan) {
        ArgumentNullException.ThrowIfNull(plan);
        return Hash(plan.Id, plan.Name, plan.Description, plan.DietType, plan.DurationDays,
            plan.TargetCaloriesPerDay, plan.IsCurated, plan.Days.Select(day => new Day(day.Id, day.DayNumber,
                day.Meals.Select(meal => new Meal(meal.Id, meal.MealType, meal.RecipeId, meal.Servings, meal.RecipeAccessible)))));
    }

    private static string Hash(Guid id, string name, string? description, string dietType, int durationDays,
        double? targetCaloriesPerDay, bool isCurated, IEnumerable<Day> days) {
        var state = new {
            id,
            name,
            description,
            dietType,
            durationDays,
            targetCaloriesPerDay,
            isCurated,
            days = days.OrderBy(day => day.DayNumber).Select(day => day with { Meals = day.Meals.OrderBy(meal => meal.Id) }),
        };
        return Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(state)));
    }

    private sealed record Day(Guid Id, int DayNumber, IEnumerable<Meal> Meals);
    private sealed record Meal(Guid Id, string MealType, Guid RecipeId, int Servings, bool Accessible);
}
