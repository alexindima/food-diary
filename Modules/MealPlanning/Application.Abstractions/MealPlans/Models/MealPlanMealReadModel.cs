namespace FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;

public sealed record MealPlanMealReadModel(
    Guid Id,
    string MealType,
    Guid RecipeId,
    string? RecipeName,
    int Servings,
    int RecipeServings,
    double? RecipeTotalCalories,
    double? RecipeTotalProteins,
    double? RecipeTotalFats,
    double? RecipeTotalCarbs) {
    public bool RecipeAccessible { get; init; } = true;
    public string? RecipeImageUrl { get; init; }
    public string? RecipeServingRevision { get; init; }
}
