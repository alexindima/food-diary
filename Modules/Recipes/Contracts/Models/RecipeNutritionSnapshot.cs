using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Contracts.Models;

public sealed record RecipeNutritionSnapshot(
    RecipeId Id,
    string Name,
    string? ImageUrl,
    int Servings,
    double? TotalCalories,
    double? TotalProteins,
    double? TotalFats,
    double? TotalCarbs,
    double? TotalFiber,
    double? TotalAlcohol,
    ProductNutrient UnknownNutrients,
    string ServingRevision) {
    public double? TotalGrams { get; init; }
    public int MissingIngredientCount { get; init; }
}
