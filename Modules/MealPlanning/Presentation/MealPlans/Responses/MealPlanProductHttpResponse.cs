namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;

public sealed record MealPlanProductHttpResponse(
    Guid Id, string MealType, Guid ProductId, string Name, double Amount, string Unit,
    double? Calories, double? Proteins, double? Fats, double? Carbs,
    int MeasurementRevision, double BaseAmount, double? CaloriesPerBase, double? ProteinsPerBase, double? FatsPerBase, double? CarbsPerBase);
