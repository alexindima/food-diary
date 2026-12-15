using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Results;

namespace FoodDiary.Modules.Products.Application.Common;

internal static class ProductUnknownNutrients {
    public static Result<ProductNutrient?> Parse(IReadOnlyList<string>? fields) {
        if (fields is null) {
            return Result.Success<ProductNutrient?>(value: null);
        }

        ProductNutrient unknown = ProductNutrient.None;
        foreach (string? field in fields) {
            if (field is null || !ProductNutrientFields.TryGetNutrient(field, out ProductNutrient nutrient) || unknown.HasFlag(nutrient)) {
                return Result.Failure<ProductNutrient?>(Errors.Validation.Invalid(
                    "unknownNutrients", "Use distinct product nutrient field names."));
            }
            unknown |= nutrient;
        }
        return Result.Success<ProductNutrient?>(unknown);
    }
}
