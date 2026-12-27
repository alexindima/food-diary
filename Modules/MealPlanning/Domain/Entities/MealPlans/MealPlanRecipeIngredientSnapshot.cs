using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;

namespace FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;

public sealed record MealPlanRecipeIngredientSnapshot(
    ProductId? ProductId,
    double Amount,
    string Name,
    MeasurementUnit? BaseUnit,
    string? Category,
    string? PublishedUnit = null) {
    public bool IsText { get; init; }
    public string? AmountText { get; init; }

    public static MeasurementUnit? ParsePublicUnit(string? unit) =>
        Enum.TryParse(unit, ignoreCase: true, out MeasurementUnit parsed) &&
        string.Equals(Enum.GetName(parsed), unit, StringComparison.OrdinalIgnoreCase) ? parsed : null;
}
