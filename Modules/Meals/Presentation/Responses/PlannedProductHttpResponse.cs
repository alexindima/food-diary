namespace FoodDiary.Modules.Meals.Presentation.Responses;

public sealed record PlannedProductHttpResponse(
    Guid MealId, Guid PlanProductId, Guid ProductId, DateOnly Date, double Amount, string Unit, string Revision,
    double BaseAmount, double? CaloriesPerBase, double? ProteinsPerBase, double? FatsPerBase, double? CarbsPerBase,
    bool CanRemoveFromPlan = false);
