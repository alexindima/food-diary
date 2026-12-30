using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;

public sealed record MealPlanProductSnapshot(
    ProductId Id, string Name, string? Category, MeasurementUnit Unit, double BaseAmount, int MeasurementRevision,
    double? Calories, double? Proteins, double? Fats, double? Carbs) {
    public double? Scale(double? nutrient, double amount) =>
        nutrient.HasValue && BaseAmount > 0
            ? Math.Round(nutrient.Value * (amount / BaseAmount), 1, MidpointRounding.ToEven)
            : null;
}
