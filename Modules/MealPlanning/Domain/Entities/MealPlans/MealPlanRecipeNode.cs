using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;

public sealed record MealPlanRecipeNode(
    RecipeId Id, string Name, int Servings, double? TotalCalories, double? TotalProteins, double? TotalFats, double? TotalCarbs,
    IReadOnlyList<MealPlanRecipeIngredientSnapshot> Ingredients, IReadOnlyList<NestedRecipeServing> NestedRecipes) {
    public bool HasHiddenIngredients { get; init; }

    internal MealPlanRecipeSnapshot Snapshot(IReadOnlyList<MealPlanRecipeIngredientSnapshot> ingredients, RecipeIngredientStatus status) =>
        new(Id, Name, Servings, ingredients, TotalCalories, TotalProteins, TotalFats, TotalCarbs) { IngredientStatus = status };
}
