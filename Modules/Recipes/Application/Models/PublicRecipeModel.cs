using System.Diagnostics.CodeAnalysis;
using FoodDiary.Modules.Recipes.Contracts.Models;

namespace FoodDiary.Modules.Recipes.Application.Models;

[ExcludeFromCodeCoverage]
public sealed record PublicRecipeModel(
    Guid Id, string Name, string? Description, string? Category,
    string? ImageUrl, IReadOnlyList<string> Images, int? PrepTime, int? CookTime, int Servings,
    double? TotalCalories, double? TotalProteins, double? TotalFats, double? TotalCarbs,
    double? TotalFiber, double? TotalAlcohol, int MissingIngredientCount,
    IReadOnlyList<PublicRecipeStepModel> Steps) {
    public double? CookedWeightGrams { get; init; }
    public IReadOnlyList<string>? UnknownNutrients { get; init; }
    public string? ServingRevision { get; init; }
    public RecipePortionSuggestion? Suggestion { get; init; }
    public string? AuthorName { get; init; }
    public string Language { get; init; } = "en";
    public IReadOnlyList<string> MissingIngredientNames { get; init; } = [];
}
