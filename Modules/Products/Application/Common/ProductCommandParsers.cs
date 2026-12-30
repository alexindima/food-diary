using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Domain.Primitives;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Results;

namespace FoodDiary.Modules.Products.Application.Common;

internal static class ProductCommandParsers {
    public static bool TryParseDefined<TEnum>(string? value, out TEnum parsed) where TEnum : struct, Enum =>
        SharedEnumValueParser.TryParse(value, out parsed) && Enum.IsDefined(parsed);

    public static Result<MeasurementUnit> ParseRequiredBaseUnit(string value, string propertyName) =>
        ParseRequiredEnum<MeasurementUnit>(
            value,
            propertyName,
            "Unknown measurement unit value.");

    public static Result<MeasurementUnit?> ParseOptionalBaseUnit(string? value, string propertyName) =>
        ParseOptionalEnum<MeasurementUnit>(
            value,
            propertyName,
            "Unknown measurement unit value.");

    public static Result<Visibility> ParseRequiredVisibility(string value, string propertyName) =>
        ParseRequiredEnum<Visibility>(
            value,
            propertyName,
            "Unknown visibility value.");

    public static Result<Visibility?> ParseOptionalVisibility(string? value, string propertyName) =>
        ParseOptionalEnum<Visibility>(
            value,
            propertyName,
            "Unknown visibility value.");

    public static Result<ProductType> ParseRequiredProductType(string value, string propertyName) =>
        ParseRequiredEnum<ProductType>(value, propertyName, "Unknown product type value.");

    public static Result<ProductType?> ParseOptionalProductType(string? value, string propertyName) =>
        ParseOptionalEnum<ProductType>(value, propertyName, "Unknown product type value.");

    private static Result<TEnum> ParseRequiredEnum<TEnum>(string value, string propertyName, string errorMessage)
        where TEnum : struct, Enum =>
        TryParseDefined(value, out TEnum parsed)
            ? Result.Success(parsed)
            : Result.Failure<TEnum>(Errors.Validation.Invalid(propertyName, errorMessage));

    private static Result<TEnum?> ParseOptionalEnum<TEnum>(
        string? value,
        string propertyName,
        string errorMessage)
        where TEnum : struct, Enum {
        if (string.IsNullOrWhiteSpace(value)) {
            return Result.Success<TEnum?>(value: null);
        }

        return TryParseDefined(value, out TEnum parsed)
            ? Result.Success<TEnum?>(parsed)
            : Result.Failure<TEnum?>(Errors.Validation.Invalid(propertyName, errorMessage));
    }
}
