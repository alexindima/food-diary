using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Products.Domain.Entities;

namespace FoodDiary.Modules.Products.Application.Common;

internal static class ProductCommandValidation {
    public static bool BeValidUnit(string? unit) =>
        ProductCommandParsers.TryParseDefined<MeasurementUnit>(unit, out _);

    public static bool BeValidVisibility(string? visibility) =>
        ProductCommandParsers.TryParseDefined<Visibility>(visibility, out _);

    public static bool BeValidProductType(string? productType) =>
        ProductCommandParsers.TryParseDefined<ProductType>(productType, out _);

    public static bool BeCanonicalBaseAmount(string? unit, double amount) =>
        !ProductCommandParsers.TryParseDefined(unit, out MeasurementUnit parsedUnit) ||
        Product.IsCanonicalBaseAmount(parsedUnit, amount);

    public static bool BeWithinDefaultPortionLimit(string? unit, double amount) =>
        !ProductCommandParsers.TryParseDefined(unit, out MeasurementUnit parsedUnit) ||
        amount <= Product.GetMaxDefaultPortionAmount(parsedUnit);

    public static bool BeWithinCaloriesLimit(string? unit, double amount) =>
        !ProductCommandParsers.TryParseDefined(unit, out MeasurementUnit parsedUnit) ||
        amount <= Product.GetMaxCaloriesPerBase(parsedUnit);

    public static bool BeWithinNutrientLimit(string? unit, double amount) =>
        !ProductCommandParsers.TryParseDefined(unit, out MeasurementUnit parsedUnit) ||
        amount <= Product.GetMaxNutrientPerBase(parsedUnit);
}
