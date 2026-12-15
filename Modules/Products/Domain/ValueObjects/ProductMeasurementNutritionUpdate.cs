using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using System.Runtime.InteropServices;

namespace FoodDiary.Modules.Products.Domain.ValueObjects;

[StructLayout(LayoutKind.Auto)]
public readonly record struct ProductMeasurementNutritionUpdate(
    MeasurementUnit? BaseUnit = null,
    double? BaseAmount = null,
    double? DefaultPortionAmount = null,
    double? CaloriesPerBase = null,
    double? ProteinsPerBase = null,
    double? FatsPerBase = null,
    double? CarbsPerBase = null,
    double? FiberPerBase = null,
    double? AlcoholPerBase = null,
    ProductNutrient? UnknownNutrients = null) {
    internal bool IsCompleteReplacement => DefaultPortionAmount.HasValue &&
        (SpecifiedNutrients | UnknownNutrients.GetValueOrDefault()) == ProductNutrition.Supported;

    internal ProductNutrient SpecifiedNutrients =>
        (CaloriesPerBase.HasValue ? ProductNutrient.Calories : ProductNutrient.None) |
        (ProteinsPerBase.HasValue ? ProductNutrient.Proteins : ProductNutrient.None) |
        (FatsPerBase.HasValue ? ProductNutrient.Fats : ProductNutrient.None) |
        (CarbsPerBase.HasValue ? ProductNutrient.Carbs : ProductNutrient.None) |
        (FiberPerBase.HasValue ? ProductNutrient.Fiber : ProductNutrient.None) |
        (AlcoholPerBase.HasValue ? ProductNutrient.Alcohol : ProductNutrient.None);
}
