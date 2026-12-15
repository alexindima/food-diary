using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Results;
using FoodDiary.Modules.Products.Domain.Entities;

namespace FoodDiary.Modules.Products.Application.Commands.UpdateProduct;

internal static class ProductUpdateLimitValidator {
    public static Result Validate(Product product, UpdateProductCommand command, ProductUpdateValues values) {
        MeasurementUnit unit = values.Unit ?? product.BaseUnit;
        double maxNutrient = Product.GetMaxNutrientPerBase(unit);
        ProductNutrient unknown = values.UnknownNutrients.GetValueOrDefault();

        if (command.BaseAmount.HasValue && !Product.IsCanonicalBaseAmount(unit, command.BaseAmount.Value)) {
            return Result.Failure(Errors.Validation.Invalid(
                nameof(command.BaseAmount),
                "BaseAmount must be 100 for G or Ml and 1 for Pcs"));
        }

        LimitCheck[] checks = [
            new(
                nameof(command.DefaultPortionAmount),
                command.DefaultPortionAmount, product.DefaultPortionAmount,
                Product.GetMaxDefaultPortionAmount(unit),
                "DefaultPortionAmount exceeds the maximum for the selected unit"),
            new(
                nameof(command.CaloriesPerBase),
                command.CaloriesPerBase, product.CaloriesPerBase,
                Product.GetMaxCaloriesPerBase(unit),
                "CaloriesPerBase exceeds the maximum for the selected unit", ProductNutrient.Calories),
            new(
                nameof(command.ProteinsPerBase),
                command.ProteinsPerBase, product.ProteinsPerBase,
                maxNutrient,
                "ProteinsPerBase exceeds the maximum for the selected unit", ProductNutrient.Proteins),
            new(
                nameof(command.FatsPerBase),
                command.FatsPerBase, product.FatsPerBase,
                maxNutrient,
                "FatsPerBase exceeds the maximum for the selected unit", ProductNutrient.Fats),
            new(
                nameof(command.CarbsPerBase),
                command.CarbsPerBase, product.CarbsPerBase,
                maxNutrient,
                "CarbsPerBase exceeds the maximum for the selected unit", ProductNutrient.Carbs),
            new(
                nameof(command.FiberPerBase),
                command.FiberPerBase, product.FiberPerBase,
                maxNutrient,
                "FiberPerBase exceeds the maximum for the selected unit", ProductNutrient.Fiber),
            new(
                nameof(command.AlcoholPerBase),
                command.AlcoholPerBase, product.AlcoholPerBase,
                maxNutrient,
                "AlcoholPerBase exceeds the maximum for the selected unit", ProductNutrient.Alcohol),
        ];

        LimitCheck? failure = checks.FirstOrDefault(check => (check.Requested(unknown) ?? check.Current) > check.MaxValue);
        if (failure is not null) {
            return Result.Failure(Errors.Validation.Invalid(failure.Field, failure.Message));
        }

        if (unit != product.BaseUnit && checks.FirstOrDefault(check => check.Requested(unknown) is null) is { } missing) {
            return Result.Failure(Errors.Validation.Invalid(missing.Field,
                "Changing units requires a new default portion and an explicit value or unknown marker for every nutrient."));
        }

        return Result.Success();
    }

    private sealed record LimitCheck(
        string Field, double? Supplied, double Current, double MaxValue, string Message,
        ProductNutrient Nutrient = ProductNutrient.None) {
        public double? Requested(ProductNutrient unknown) =>
            (unknown & Nutrient) != ProductNutrient.None ? 0 : Supplied;
    }
}
