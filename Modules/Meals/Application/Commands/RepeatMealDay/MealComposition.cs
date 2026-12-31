using FoodDiary.Modules.Meals.Application.Common.Validation;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;

namespace FoodDiary.Modules.Meals.Application.Commands.RepeatMealDay;

/// <summary>Compare the actual scaled foods, independently of the order, clock, and entry metadata.</summary>
internal sealed class MealComposition {
    private readonly record struct Food(Guid? Product, Guid? Recipe, string? Name, string? Unit,
        int MeasurementRevision = 0, string? ServingRevision = null);

    private readonly MealType _type;
    private readonly Dictionary<Food, double> _quantities = [];
    private readonly double[] _totals;

    public MealComposition(Meal meal, double servings = 1) {
        _type = meal.MealType ?? MealType.Other;
        foreach (MealItem item in meal.Items) {
            Food food = item.ProductId is { } product
                ? new Food(product.Value, Recipe: null, Name: null, item.SnapshotUnit?.ToUpperInvariant(), item.SnapshotProductRevision)
                : new Food(Product: null, item.RecipeId?.Value, Name: null, Unit: null,
                    ServingRevision: item.RecipeId.HasValue && item.HasNutritionSnapshot ? RecordedRecipeServing.Revision(item) : null);
            Add(food, item.Amount * servings);
        }
        foreach (MealAiItem item in meal.AiSessions.SelectMany(session => session.Items)
                     .Where(item => MealContents.CountsAsFood(item.Resolution))) {
            Add(new Food(Product: null, Recipe: null, item.NameEn.Trim().ToLowerInvariant(), item.Unit.Trim().ToLowerInvariant()),
                item.Amount * servings);
        }

        // Legacy manual meals can contain totals only.
        _totals = _quantities.Count > 0 ? [] : [
            Round(meal.TotalCalories * servings), Round(meal.TotalProteins * servings), Round(meal.TotalFats * servings),
            Round(meal.TotalCarbs * servings), Round(meal.TotalFiber * servings), Round(meal.TotalAlcohol * servings),
        ];
    }

    public bool Matches(MealComposition other) =>
        _type == other._type && _quantities.Count == other._quantities.Count &&
        _totals.AsSpan().SequenceEqual(other._totals) &&
        _quantities.All(pair => other._quantities.TryGetValue(pair.Key, out double amount) && Round(pair.Value) == Round(amount));

    private void Add(Food key, double amount) => _quantities[key] = _quantities.GetValueOrDefault(key) + amount;
    private static double Round(double value) => Math.Round(value, 6, MidpointRounding.AwayFromZero);
}
