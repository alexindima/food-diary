namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;

public sealed record MealPlanDayModel(
    Guid Id,
    int DayNumber,
    IReadOnlyList<MealPlanMealModel> Meals) {
    public IReadOnlyList<MealPlanProductModel> Products { get; init; } = [];
    public bool HasUnavailableMeals { get; init; }
}
