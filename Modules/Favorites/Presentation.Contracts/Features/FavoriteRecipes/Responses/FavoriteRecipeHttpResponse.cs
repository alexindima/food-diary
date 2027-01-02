namespace FoodDiary.Modules.Favorites.Presentation.Contracts.Features.FavoriteRecipes.Responses;

public sealed record FavoriteRecipeHttpResponse(
    Guid Id,
    Guid RecipeId,
    string? Name,
    DateTime CreatedAtUtc,
    string RecipeName,
    string? ImageUrl,
    double? TotalCalories,
    int Servings,
    int? TotalTimeMinutes,
    int IngredientCount) {
    public double TotalProteins { get; init; }
    public double TotalFats { get; init; }
    public double TotalCarbs { get; init; }
    public double TotalFiber { get; init; }
    public double TotalAlcohol { get; init; }
    public double? PreferredServings { get; init; }
    public string? ServingRevision { get; init; }
    public double? CookedWeightGrams { get; init; }
    public IReadOnlyList<string> UnknownNutrients { get; init; } = [];
    public IReadOnlyList<string> IngredientNames { get; init; } = [];
}
