namespace FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;

public sealed record FavoriteRecipeSourceModel(
    string Name,
    string? ImageUrl,
    double? TotalCalories,
    double? ManualCalories,
    int Servings,
    int? PrepTime,
    int? CookTime,
    int IngredientCount) {
    public double TotalProteins { get; init; }
    public double TotalFats { get; init; }
    public double TotalCarbs { get; init; }
    public double TotalFiber { get; init; }
    public double TotalAlcohol { get; init; }
    public string? ServingRevision { get; init; }
    public double? CookedWeightGrams { get; init; }
    public IReadOnlyList<string> UnknownNutrients { get; init; } = [];
}
