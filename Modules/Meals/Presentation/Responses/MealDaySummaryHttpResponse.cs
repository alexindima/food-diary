namespace FoodDiary.Modules.Meals.Presentation.Responses;

public sealed record MealDaySummaryHttpResponse(
    DateOnly Date, double TotalCalories, int MealCount,
    double TotalProteins = 0, double TotalFats = 0, double TotalCarbs = 0, double TotalFiber = 0,
    double? CalorieGoal = null, double? ProteinGoal = null, double? FatGoal = null, double? CarbGoal = null, double? FiberGoal = null) {
    public IReadOnlyList<string>? UnknownNutrients { get; init; }
}
