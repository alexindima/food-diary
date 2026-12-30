namespace FoodDiary.Modules.Recipes.Presentation.Requests;

public sealed record UpdateRecipeHttpRequest(
    string? Name,
    string? Description,
    bool ClearDescription,
    string? Comment,
    bool ClearComment,
    string? Category,
    bool ClearCategory,
    string? ImageUrl,
    bool ClearImageUrl,
    Guid? ImageAssetId,
    bool ClearImageAssetId,
    int? PrepTime,
    int? CookTime,
    int? Servings,
    string? Visibility,
    bool CalculateNutritionAutomatically,
    double? ManualCalories,
    double? ManualProteins,
    double? ManualFats,
    double? ManualCarbs,
    double? ManualFiber,
    double? ManualAlcohol,
    IReadOnlyList<RecipeStepHttpRequest>? Steps) {
    public double? CookedWeightGrams { get; init; }
    public bool ClearCookedWeightGrams { get; init; }
    public bool ClearPrepTime { get; init; }
    public bool ClearCookTime { get; init; }
    public bool? LanguageConfirmed { get; init; }
    public string? Language { get; init; }
    public IReadOnlyList<Guid>? ImageAssetIds { get; init; }
}
