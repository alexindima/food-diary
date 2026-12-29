namespace FoodDiary.Modules.Meals.Presentation.Responses;

public sealed record PlannedMealHttpResponse(
    Guid MealId, Guid PlanMealId, DateOnly Date, Guid RecipeId, double Servings, string Revision);
