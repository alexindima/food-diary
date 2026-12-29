namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;

public sealed record MealPlanMealHttpResponse(
    Guid Id,
    string MealType,
    Guid RecipeId,
    string? RecipeName,
    int Servings,
    double? Calories,
    double? Proteins,
    double? Fats,
    double? Carbs) {
    public string? RecipeImageUrl { get; init; }
    public string? RecipeServingRevision { get; init; }
}
