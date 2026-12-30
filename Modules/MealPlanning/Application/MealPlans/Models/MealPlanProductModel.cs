namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;

public sealed record MealPlanProductModel(
    Guid Id, string MealType, Guid ProductId, string Name, double Amount, string Unit,
    double? Calories, double? Proteins, double? Fats, double? Carbs,
    int MeasurementRevision, double BaseAmount, double? CaloriesPerBase, double? ProteinsPerBase, double? FatsPerBase, double? CarbsPerBase);
