using FoodDiary.Modules.Products.Domain.Contracts.Enums;
namespace FoodDiary.Modules.Recipes.Contracts.Models;

public sealed record RecipeOverviewIngredientReadItem(
    Guid Id,
    double Amount,
    Guid? ProductId,
    string? ProductName,
    string? ProductBaseUnit,
    double? ProductBaseAmount,
    double? ProductCaloriesPerBase,
    double? ProductProteinsPerBase,
    double? ProductFatsPerBase,
    double? ProductCarbsPerBase,
    double? ProductFiberPerBase,
    double? ProductAlcoholPerBase,
    Guid? NestedRecipeId,
    string? NestedRecipeName,
    int? NestedRecipeServings,
    double? NestedRecipeTotalCalories,
    double? NestedRecipeTotalProteins,
    double? NestedRecipeTotalFats,
    double? NestedRecipeTotalCarbs,
    double? NestedRecipeTotalFiber,
    double? NestedRecipeTotalAlcohol,
    bool ProductIsAccessible = true,
    bool NestedRecipeIsAccessible = true) {
    public int MissingIngredientCount => Math.Max(NestedRecipeMissingIngredientCount, UnknownNutrients == ProductNutrient.None ? 0 : 1);
    public ProductNutrient UnknownNutrients { get; init; }
    public double? NestedRecipeTotalGrams { get; init; }
    public string? NestedRecipeRevision => NestedRecipeId is { } id && NestedRecipeServings is { } servings
        ? RecipeServingRevision.Create(id, servings, NestedRecipeTotalCalories, NestedRecipeTotalProteins,
            NestedRecipeTotalFats, NestedRecipeTotalCarbs, NestedRecipeTotalFiber,
            NestedRecipeTotalAlcohol, UnknownNutrients, NestedRecipeTotalGrams)
        : null;
    public int? ProductMeasurementRevision { get; init; }
    public string? PublicName { get; init; }
    public string? PublicUnit { get; init; }
    public string? TextName { get; init; }
    public string? AmountText { get; init; }
    public int NestedRecipeMissingIngredientCount { get; init; }
}
