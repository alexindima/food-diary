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
    public double? CookedWeightGrams { get; init; }
    public int? PrepTime { get; init; }
    public int? CookTime { get; init; }
    public int IngredientCount { get; init; }
    public int MissingIngredientCount { get; init; }

    // Non-nullable summaries must mark omitted manual values as unavailable, even when
    // every ingredient is known. The original nulls still participate in the revision.
    public IReadOnlyList<string> UnavailableFields => ProductNutrientFields.Format(
        UnknownNutrients
        | (TotalCalories is null ? ProductNutrient.Calories : ProductNutrient.None)
        | (TotalProteins is null ? ProductNutrient.Proteins : ProductNutrient.None)
        | (TotalFats is null ? ProductNutrient.Fats : ProductNutrient.None)
        | (TotalCarbs is null ? ProductNutrient.Carbs : ProductNutrient.None)
        | (TotalFiber is null ? ProductNutrient.Fiber : ProductNutrient.None)
        | (TotalAlcohol is null ? ProductNutrient.Alcohol : ProductNutrient.None)) ?? [];
}
