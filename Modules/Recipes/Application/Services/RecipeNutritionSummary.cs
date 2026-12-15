using FoodDiary.Modules.Products.Domain.Contracts.Enums;
namespace FoodDiary.Modules.Recipes.Application.Services;

public sealed record RecipeNutritionSummary(
    double? TotalCalories,
    double? TotalProteins,
    double? TotalFats,
    double? TotalCarbs,
    double? TotalFiber,
    double? TotalAlcohol) {
    public ProductNutrient UnknownNutrients { get; init; }
    public int MissingIngredientCount { get; init; }
}
