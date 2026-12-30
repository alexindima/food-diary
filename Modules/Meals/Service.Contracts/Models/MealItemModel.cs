using System.Diagnostics.CodeAnalysis;

namespace FoodDiary.Modules.Meals.Service.Contracts.Models;

[ExcludeFromCodeCoverage]
public sealed record MealItemModel(
    Guid Id,
    Guid MealId,
    double Amount,
    Guid? ProductId,
    string? ProductName,
    string? ProductImageUrl,
    string? ProductBaseUnit,
    double? ProductBaseAmount,
    double? ProductCaloriesPerBase,
    double? ProductProteinsPerBase,
    double? ProductFatsPerBase,
    double? ProductCarbsPerBase,
    double? ProductFiberPerBase,
    double? ProductAlcoholPerBase,
    Guid? RecipeId,
    string? RecipeName,
    string? RecipeImageUrl,
    int? RecipeServings,
    double? RecipeTotalCalories,
    double? RecipeTotalProteins,
    double? RecipeTotalFats,
    double? RecipeTotalCarbs,
    double? RecipeTotalFiber,
    double? RecipeTotalAlcohol,
    int? ProductQualityScore,
    string? ProductQualityGrade,
    Guid? SourceAiItemId = null,
    string Origin = "Manual") {
    public string? RecipeServingRevision { get; init; }
    public double? RecipeTotalGrams { get; init; }
    public int? ProductMeasurementRevision { get; init; }
    public IReadOnlyList<string>? UnknownNutrients { get; init; }
}
