namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;

public sealed record PlannedIngredientHttpResponse(string Name, double? Amount, string? Unit, string? Note);
