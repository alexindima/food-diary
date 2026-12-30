namespace FoodDiary.Modules.Recipes.Presentation.Responses;

public sealed record PublicRecipeHttpResponse(
    Guid Id, string Name, string? Description, string? Category,
    string? ImageUrl, IReadOnlyList<string> Images, int? PrepTime, int? CookTime, int Servings,
    double? TotalCalories, double? TotalProteins, double? TotalFats, double? TotalCarbs,
    double? TotalFiber, double? TotalAlcohol, int MissingIngredientCount,
    IReadOnlyList<PublicRecipeStepHttpResponse> Steps) {
    public double? CookedWeightGrams { get; init; }
    public IReadOnlyList<string>? UnknownNutrients { get; init; }
    public string? ServingRevision { get; init; }
    public double? RecommendedPortions { get; init; }
    public double? AlternatePortions { get; init; }
    public string? PortionGroup { get; init; }
    public string? PortionReason { get; init; }
    public string? AlternateReason { get; init; }
    public string? AuthorName { get; init; }
    public string Language { get; init; } = "en";
    public IReadOnlyList<string> MissingIngredientNames { get; init; } = [];
}
