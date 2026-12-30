namespace FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;

public sealed record MealPlanDayReadModel(
    Guid Id,
    int DayNumber,
    IReadOnlyList<MealPlanMealReadModel> Meals) {
    public IReadOnlyList<MealPlanProductReadModel> Products { get; init; } = [];
    public bool HasUnavailableMeals { get; init; }
}
