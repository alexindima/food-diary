using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Application.Common.Validation;
using FoodDiary.Modules.Meals.Application.Common;
using FoodDiary.Modules.Meals.Domain.Entities;

namespace FoodDiary.Modules.Meals.Application.Services;

internal static class MealManualItemAppender {
    public static Result Replace(Meal meal, IReadOnlyList<MealItemInput> items) {
        // The HTTP input has no row ID. Match unchanged manual lines once each, including duplicates.
        // Only rows loaded from this meal are eligible, never data supplied by the client.
        var retained = meal.Items
            .Where(item => item.Origin == MealItemOrigin.Manual && item.SourceAiItemId is null && item.HasNutritionSnapshot)
            .OrderBy(item => item.Id.Value)
            .GroupBy(item => (item.ProductId?.Value, item.RecipeId?.Value, item.Amount))
            .ToDictionary(group => group.Key, group => new Queue<MealItem>(group));
        HashSet<MealItem> removed = [.. meal.Items];
        bool Retain(MealItemInput input, double amount) {
            if (!retained.TryGetValue((input.ProductId, input.RecipeId, amount), out Queue<MealItem>? matches) ||
                !matches.TryDequeue(out MealItem? existing)) {
                return false;
            }
            return removed.Remove(existing);
        }

        // Give exact matches first choice, independent of input order. Older clients convert
        // servings to grams and back, which can move the value by one representable step.
        List<MealItemInput> unmatched = [];
        foreach (MealItemInput input in items) {
            if (!IsManual(input) || !Retain(input, input.Amount)) {
                unmatched.Add(input);
            }
        }
        List<MealItemInput> added = [];
        foreach (MealItemInput input in unmatched) {
            if (input.RecipeId.HasValue && input.ProductId is null && IsManual(input) &&
                input.Amount > 0 && double.IsNormal(input.Amount) &&
                (Retain(input, Math.BitDecrement(input.Amount)) || Retain(input, Math.BitIncrement(input.Amount)))) {
                continue;
            }
            added.Add(input);
        }

        foreach (MealItem item in removed) {
            meal.RemoveItem(item);
        }
        return Add(meal, added);
    }

    private static bool IsManual(MealItemInput input) =>
        input.SourceAiItemId is null && TryParseMealItemOrigin(input.Origin, out MealItemOrigin origin) && origin == MealItemOrigin.Manual;

    public static Result Add(Meal meal, IEnumerable<MealItemInput> items) {
        foreach (MealItemInput item in items) {
            Result validation = MealItemValidator.Validate(item);
            if (validation.IsFailure) {
                return validation;
            }

            Result<ProductId?> productIdResult = OptionalEntityIdValidator.Parse(
                item.ProductId,
                nameof(item.ProductId),
                "Product id",
                value => new ProductId(value));
            if (productIdResult.IsFailure) {
                return productIdResult;
            }

            Result<RecipeId?> recipeIdResult = OptionalEntityIdValidator.Parse(
                item.RecipeId,
                nameof(item.RecipeId),
                "Recipe id",
                value => new RecipeId(value));
            if (recipeIdResult.IsFailure) {
                return recipeIdResult;
            }

            if (productIdResult.Value.HasValue) {
                MealItem mealItem = meal.AddProduct(productIdResult.Value.Value, ProductUnitQuantity.FromUnits(item.Amount));
                mealItem.ExpectProductMeasurement(item.ExpectedProductRevision, item.ExpectedProductUnit);
                Result sourceResult = ApplySource(mealItem, item);
                if (sourceResult.IsFailure) {
                    return sourceResult;
                }
            } else if (recipeIdResult.Value.HasValue) {
                MealItem mealItem = meal.AddRecipe(recipeIdResult.Value.Value, RecipeServingQuantity.FromServings(item.Amount));
                Result sourceResult = ApplySource(mealItem, item);
                if (sourceResult.IsFailure) {
                    return sourceResult;
                }
            }
        }

        return Result.Success();
    }

    private static Result ApplySource(MealItem mealItem, MealItemInput item) {
        if (!TryParseMealItemOrigin(item.Origin, out MealItemOrigin origin)) {
            return Result.Failure(
                Errors.Validation.Invalid(nameof(item.Origin), "Unknown meal item origin value."));
        }

        Result<MealAiItemId?> sourceAiItemIdResult = OptionalEntityIdValidator.Parse(
            item.SourceAiItemId,
            nameof(item.SourceAiItemId),
            "Source AI item id",
            value => new MealAiItemId(value));
        if (sourceAiItemIdResult.IsFailure) {
            return sourceAiItemIdResult;
        }

        if (sourceAiItemIdResult.Value.HasValue || origin != MealItemOrigin.Manual) {
            return Result.Failure(
                Errors.Validation.Invalid(
                    "Items",
                    "Manual meal items cannot declare AI provenance; AI source links are assigned by the server."));
        }

        mealItem.ApplySource(sourceAiItemIdResult.Value, origin);

        return Result.Success();
    }

    private static bool TryParseMealItemOrigin(string? origin, out MealItemOrigin result) {
        if (!string.IsNullOrWhiteSpace(origin)) {
            return EnumValueParser.TryParse(origin, out result);
        }

        result = MealItemOrigin.Manual;
        return true;
    }
}
