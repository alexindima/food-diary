using System.Diagnostics.CodeAnalysis;

namespace FoodDiary.Modules.Recipes.Application.Models;

[ExcludeFromCodeCoverage]
public sealed record RecipeModel(
    Guid Id,
    string Name,
    string? Description,
    string? Comment,
    string? Category,
    string? ImageUrl,
    Guid? ImageAssetId,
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
    string Visibility,
    int UsageCount,
    DateTime CreatedAt,
    bool IsOwnedByCurrentUser,
    int QualityScore,
    string QualityGrade,
    IReadOnlyList<RecipeStepModel> Steps,
    bool IsFavorite,
    Guid? FavoriteRecipeId) {
    public double? CookedWeightGrams { get; init; }
    public double? PreferredServings { get; init; }
    public string? ServingRevision { get; init; }
    public string? Revision { get; init; }
    public IReadOnlyList<string>? UnknownNutrients { get; init; }
    public bool LanguageConfirmed { get; init; }
    public string Language { get; init; } = "en";
    public int MissingIngredientCount { get; init; }
    public IReadOnlyList<RecipeImageModel> Images { get; init; } = [];
    public Guid? PublicationRevisionId { get; init; }
    public string? PublicationStatus { get; init; }
    public string? PublicationReason { get; init; }
}
