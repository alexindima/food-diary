using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using System.Runtime.InteropServices;

namespace FoodDiary.Modules.Products.Domain.ValueObjects;

[StructLayout(LayoutKind.Auto)]
public readonly record struct ProductNutrition {
    public double CaloriesPerBase { get; }
    public double ProteinsPerBase { get; }
    public double FatsPerBase { get; }
    public double CarbsPerBase { get; }
    public double FiberPerBase { get; }
    public double AlcoholPerBase { get; }

    public ProductNutrition(
        double caloriesPerBase,
        double proteinsPerBase,
        double fatsPerBase,
        double carbsPerBase,
        double fiberPerBase,
        double alcoholPerBase) {
        CaloriesPerBase = EnsureNonNegative(caloriesPerBase, nameof(caloriesPerBase));
        ProteinsPerBase = EnsureNonNegative(proteinsPerBase, nameof(proteinsPerBase));
        FatsPerBase = EnsureNonNegative(fatsPerBase, nameof(fatsPerBase));
        CarbsPerBase = EnsureNonNegative(carbsPerBase, nameof(carbsPerBase));
        FiberPerBase = EnsureNonNegative(fiberPerBase, nameof(fiberPerBase));
        AlcoholPerBase = EnsureNonNegative(alcoholPerBase, nameof(alcoholPerBase));
    }

    public static ProductNutrition Create(
        double caloriesPerBase,
        double proteinsPerBase,
        double fatsPerBase,
        double carbsPerBase,
        double fiberPerBase,
        double alcoholPerBase) {
        return new ProductNutrition(
            EnsureNonNegative(caloriesPerBase, nameof(caloriesPerBase)),
            EnsureNonNegative(proteinsPerBase, nameof(proteinsPerBase)),
            EnsureNonNegative(fatsPerBase, nameof(fatsPerBase)),
            EnsureNonNegative(carbsPerBase, nameof(carbsPerBase)),
            EnsureNonNegative(fiberPerBase, nameof(fiberPerBase)),
            EnsureNonNegative(alcoholPerBase, nameof(alcoholPerBase)));
    }

    public ProductNutrition With(
        double? caloriesPerBase = null,
        double? proteinsPerBase = null,
        double? fatsPerBase = null,
        double? carbsPerBase = null,
        double? fiberPerBase = null,
        double? alcoholPerBase = null) {
        return new ProductNutrition(
            caloriesPerBase.HasValue
                ? EnsureNonNegative(caloriesPerBase.Value, nameof(caloriesPerBase))
                : CaloriesPerBase,
            proteinsPerBase.HasValue
                ? EnsureNonNegative(proteinsPerBase.Value, nameof(proteinsPerBase))
                : ProteinsPerBase,
            fatsPerBase.HasValue
                ? EnsureNonNegative(fatsPerBase.Value, nameof(fatsPerBase))
                : FatsPerBase,
            carbsPerBase.HasValue
                ? EnsureNonNegative(carbsPerBase.Value, nameof(carbsPerBase))
                : CarbsPerBase,
            fiberPerBase.HasValue
                ? EnsureNonNegative(fiberPerBase.Value, nameof(fiberPerBase))
                : FiberPerBase,
            alcoholPerBase.HasValue
                ? EnsureNonNegative(alcoholPerBase.Value, nameof(alcoholPerBase))
                : AlcoholPerBase);
    }

    internal ProductNutrition WithoutUnknownValues(ProductNutrient unknown) {
        const ProductNutrient supported = ProductNutrient.Calories | ProductNutrient.Proteins | ProductNutrient.Fats |
            ProductNutrient.Carbs | ProductNutrient.Fiber | ProductNutrient.Alcohol;
        if ((unknown & ~supported) != ProductNutrient.None) {
            throw new ArgumentOutOfRangeException(nameof(unknown));
        }
        return With(
            caloriesPerBase: unknown.HasFlag(ProductNutrient.Calories) ? 0 : null,
            proteinsPerBase: unknown.HasFlag(ProductNutrient.Proteins) ? 0 : null,
            fatsPerBase: unknown.HasFlag(ProductNutrient.Fats) ? 0 : null,
            carbsPerBase: unknown.HasFlag(ProductNutrient.Carbs) ? 0 : null,
            fiberPerBase: unknown.HasFlag(ProductNutrient.Fiber) ? 0 : null,
            alcoholPerBase: unknown.HasFlag(ProductNutrient.Alcohol) ? 0 : null);
    }

    public bool IsCloseTo(ProductNutrition other, double epsilon) {
        return Math.Abs(CaloriesPerBase - other.CaloriesPerBase) <= epsilon
               && Math.Abs(ProteinsPerBase - other.ProteinsPerBase) <= epsilon
               && Math.Abs(FatsPerBase - other.FatsPerBase) <= epsilon
               && Math.Abs(CarbsPerBase - other.CarbsPerBase) <= epsilon
               && Math.Abs(FiberPerBase - other.FiberPerBase) <= epsilon
               && Math.Abs(AlcoholPerBase - other.AlcoholPerBase) <= epsilon;
    }

    private static double EnsureNonNegative(double value, string paramName) {
        if (double.IsNaN(value) || double.IsInfinity(value)) {
            throw new ArgumentOutOfRangeException(paramName, "Value must be a finite number.");
        }

        return value < 0
            ? throw new ArgumentOutOfRangeException(paramName, "Value must be non-negative.")
            : value;
    }
}
