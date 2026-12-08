using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Results;

namespace FoodDiary.Modules.Products.Application.Common;

internal static class ProductUnknownNutrients {
    private static readonly Dictionary<string, ProductNutrient> Fields = new(StringComparer.Ordinal) {
        ["caloriesPerBase"] = ProductNutrient.Calories,
        ["proteinsPerBase"] = ProductNutrient.Proteins,
        ["fatsPerBase"] = ProductNutrient.Fats,
        ["carbsPerBase"] = ProductNutrient.Carbs,
        ["fiberPerBase"] = ProductNutrient.Fiber,
        ["alcoholPerBase"] = ProductNutrient.Alcohol,
    };

    public static Result<ProductNutrient?> Parse(IReadOnlyList<string>? fields) {
        if (fields is null) {
            return Result.Success<ProductNutrient?>(value: null);
        }

        ProductNutrient unknown = ProductNutrient.None;
        foreach (string? field in fields) {
            if (field is null || !Fields.TryGetValue(field, out ProductNutrient nutrient) || unknown.HasFlag(nutrient)) {
                return Result.Failure<ProductNutrient?>(Errors.Validation.Invalid(
                    "unknownNutrients", "Use distinct product nutrient field names."));
            }
            unknown |= nutrient;
        }
        return Result.Success<ProductNutrient?>(unknown);
    }

    public static IReadOnlyList<string>? Format(ProductNutrient unknown) =>
        unknown == ProductNutrient.None ? null : [.. Fields.Where(field => unknown.HasFlag(field.Value)).Select(field => field.Key)];
}
