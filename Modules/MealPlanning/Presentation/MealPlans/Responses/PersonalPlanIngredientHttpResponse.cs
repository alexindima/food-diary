namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;

public sealed record PersonalPlanIngredientHttpResponse(string Name, double? Amount, string? Unit, string? Note);
