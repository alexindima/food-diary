using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Domain.Enums;

namespace FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;

public sealed record MealPlanRecipeSnapshot(
    RecipeId Id,
    string Name,
    int Servings,
    IReadOnlyList<MealPlanRecipeIngredientSnapshot> Ingredients,
    double? TotalCalories = null,
    double? TotalProteins = null,
    double? TotalFats = null,
    double? TotalCarbs = null) {
    // The plan still needs the visible recipe's name and nutrition when a complete shopping list is impossible.
    public RecipeIngredientStatus IngredientStatus { get; init; }
    public string? ImageUrl { get; init; }
    public string? ServingRevision { get; init; }
    public bool HasHiddenIngredients { get; init; }
}

