namespace FoodDiary.Modules.Meals.Presentation.Responses;

public sealed record PlannedMealHttpResponse(
    Guid MealId, Guid PlanMealId, DateOnly Date, Guid RecipeId, double Servings, string Revision,
    double? CaloriesPerServing, double? ProteinsPerServing, double? FatsPerServing, double? CarbsPerServing,
    bool CanRemoveFromPlan = false);
