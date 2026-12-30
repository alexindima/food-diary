namespace FoodDiary.Modules.Meals.Application.Abstractions.Models;

public sealed record MealDaySummary(
    DateOnly Date, double TotalCalories, int MealCount,
    double TotalProteins, double TotalFats, double TotalCarbs, double TotalFiber) {
    public double? CalorieGoal { get; init; }
    public double? ProteinGoal { get; init; }
    public double? FatGoal { get; init; }
    public double? CarbGoal { get; init; }
    public double? FiberGoal { get; init; }
    public IReadOnlyList<string>? UnknownNutrients { get; init; }
}
