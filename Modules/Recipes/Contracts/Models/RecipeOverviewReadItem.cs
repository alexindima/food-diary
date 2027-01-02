using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Contracts.Models;

public sealed record RecipeOverviewReadItem(
    RecipeId Id,
    UserId UserId,
    string Name,
    string? Description,
    string? Comment,
    string? Category,
    string? ImageUrl,
    ImageAssetId? ImageAssetId,
    int? PrepTime,
    int? CookTime,
    int Servings,
    double? TotalCalories,
    double? TotalProteins,
    double? TotalFats,
    double? TotalCarbs,
    double? TotalFiber,
    double? TotalAlcohol,
    bool IsNutritionAutoCalculated,
    double? ManualCalories,
    double? ManualProteins,
    double? ManualFats,
    double? ManualCarbs,
    double? ManualFiber,
    double? ManualAlcohol,
    Visibility Visibility,
    int UsageCount,
    DateTime CreatedOnUtc,
    bool IsOwnedByCurrentUser,
    int QualityScore,
    string QualityGrade,
    IReadOnlyList<RecipeOverviewStepReadItem> Steps) {
    public double? CookedWeightGrams { get; init; }
    public bool IsPickerSummary { get; init; }
    public double? IngredientWeightGrams { get; init; }
    public string ServingRevision => RecipeServingRevision.Create(Id.Value, Servings, TotalCalories, TotalProteins,
        TotalFats, TotalCarbs, TotalFiber, TotalAlcohol, UnknownNutrients, CookedWeightGrams ?? IngredientWeightGrams ?? RecipeServingRevision.TotalGrams(
            Steps.SelectMany(step => step.Ingredients).Select(item => (item.Amount, item.ProductBaseUnit))));
    public ProductNutrient UnknownNutrients { get; init; }
    public RecipePortionSuggestion? Suggestion { get; init; }
    public bool LanguageConfirmed { get; init; }
    public string? AuthorName { get; init; }
    public string Language { get; init; } = "en";
    public int MissingIngredientCount { get; init; }
    public IReadOnlyList<RecipeImageReadItem> Images { get; init; } = [];
}
