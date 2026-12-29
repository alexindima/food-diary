namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;

public sealed record PersonalPlanPreviewHttpResponse(
    MealPlanHttpResponse Plan, IReadOnlyList<PersonalPlanIngredientHttpResponse> Ingredients);
