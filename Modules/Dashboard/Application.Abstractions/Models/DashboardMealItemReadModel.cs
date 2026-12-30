namespace FoodDiary.Modules.Dashboard.Application.Abstractions.Models;

public sealed record DashboardMealItemReadModel(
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
    int? ProductQualityScore,
    string? ProductQualityGrade,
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
    Guid? SourceAiItemId,
    string Origin) {
    public double? RecipeTotalGrams { get; init; }
    public int? ProductMeasurementRevision { get; init; }
    public IReadOnlyList<string>? UnknownNutrients { get; init; }
}
