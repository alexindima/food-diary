using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Contracts.Models;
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
        // The diary editor submits the whole list. A quantity correction to the same planned
        // product must retain both the plan link and the measurement recorded on that line.
        if (meal.SourcePlanMealId.HasValue && meal.Items.Count == 1 && items is [var requested] &&
            meal.Items.Single() is { ProductId: { } productId, SnapshotUnit: { } unit } recorded &&
            recorded.Origin == MealItemOrigin.Manual && recorded.SourceAiItemId is null && recorded.HasNutritionSnapshot &&
            requested.ProductId == productId.Value && requested.RecipeId is null && IsManual(requested) &&
            requested.ExpectedProductRevision == recorded.SnapshotProductRevision &&
            string.Equals(requested.ExpectedProductUnit, unit, StringComparison.OrdinalIgnoreCase)) {
            Result validation = MealItemValidator.Validate(requested);
            if (validation.IsFailure) {
                return validation;
            }
            meal.UpdatePlannedProductQuantity(ProductUnitQuantity.FromUnits(requested.Amount));
            return Result.Success();
        }

        // The HTTP input has no row ID. Match unchanged manual lines once each, including duplicates.
        // Only rows loaded from this meal are eligible, never data supplied by the client.
        MealItem[] manual = [.. meal.Items
            .Where(item => item.Origin == MealItemOrigin.Manual && item.SourceAiItemId is null && item.HasNutritionSnapshot)
            .OrderBy(item => item.Id.Value)];
        // Reselecting the same quantity after a nutrition or unit change must check the new
        // measurement against the catalogue. An untouched line keeps its recorded nutrition.
        MealItem[] products = [.. manual.Where(item => item.ProductId.HasValue && item.RecipeId is null)];
        var byMeasurement = products
            .GroupBy(item => (item.ProductId!.Value.Value, item.Amount, item.SnapshotProductRevision, item.SnapshotUnit?.ToUpperInvariant()))
            .ToDictionary(group => group.Key, group => new Queue<MealItem>(group));
        var byProductRevision = products
            .GroupBy(item => (item.ProductId!.Value.Value, item.Amount, item.SnapshotProductRevision))
            .ToDictionary(group => group.Key, group => new Queue<MealItem>(group));
        // Two servings of the same recipe can belong to different yields, even at the same quantity.
        (MealItem Item, string Revision)[] recipes = [.. manual
            .Where(item => item.RecipeId.HasValue && item.ProductId is null)
            .Select(item => (Item: item, Revision: RecipeServingRevision.Create(item.RecipeId!.Value.Value, 1,
                item.SnapshotCaloriesPerBase, item.SnapshotProteinsPerBase, item.SnapshotFatsPerBase,
                item.SnapshotCarbsPerBase, item.SnapshotFiberPerBase, item.SnapshotAlcoholPerBase,
                item.SnapshotUnknownNutrients, item.SnapshotRecipeGramsPerServing)))];
        var byRecipeRevision = recipes.GroupBy(row => (row.Item.RecipeId!.Value.Value, row.Item.Amount, row.Revision))
            .ToDictionary(group => group.Key, group => new Queue<MealItem>(group.Select(row => row.Item)));
        var byRecipe = recipes.GroupBy(row => (row.Item.RecipeId!.Value.Value, row.Item.Amount))
            .ToDictionary(group => group.Key, group => new Queue<MealItem>(group.Select(row => row.Item)));
        HashSet<MealItem> removed = [.. meal.Items];
        bool Retain(MealItemInput input, double amount) {
            Queue<MealItem>? matches = input switch {
                { ProductId: { } id, RecipeId: null, ExpectedProductUnit: { } unit } =>
                    byMeasurement.GetValueOrDefault((id, amount, input.ExpectedProductRevision, unit.ToUpperInvariant())),
                { ProductId: { } id, RecipeId: null } => byProductRevision.GetValueOrDefault((id, amount, input.ExpectedProductRevision)),
                { RecipeId: { } id, ProductId: null, ExpectedRecipeRevision: { } revision } =>
                    byRecipeRevision.GetValueOrDefault((id, amount, revision)),
                { RecipeId: { } id, ProductId: null } => byRecipe.GetValueOrDefault((id, amount)),
                _ => null,
            };
            while (matches is not null && matches.TryDequeue(out MealItem? existing)) {
                if (removed.Remove(existing)) {
                    return true;
                }
            }
            return false;
        }

        // Give exact matches first choice, independent of input order. Older clients convert
        // servings to grams and back, which can move the value by one representable step.
        List<MealItemInput> unmatched = [];
        foreach (MealItemInput input in items) {
            if (!IsManual(input) || input is { ProductId: not null, ExpectedProductUnit: null } || !Retain(input, input.Amount)) {
                unmatched.Add(input);
            }
        }
        List<MealItemInput> added = [];
        foreach (MealItemInput input in unmatched) {
            // A client omitting the unit must not claim a duplicate before an explicit match.
            if (input is { ProductId: not null, ExpectedProductUnit: null } && IsManual(input) && Retain(input, input.Amount)) {
                continue;
            }
            if (input.RecipeId.HasValue && input.ProductId is null && IsManual(input) &&
                input.Amount > 0 && double.IsNormal(input.Amount) &&
                (Retain(input, Math.BitDecrement(input.Amount)) || Retain(input, Math.BitIncrement(input.Amount)))) {
                continue;
            }
            added.Add(input);
        }

        // A historical serving is stored per portion. A quantity edit can reuse that exact
        // snapshot only within this meal, once per unmatched original line.
        var snapshots = recipes.Where(row => removed.Contains(row.Item))
            .GroupBy(row => row.Revision, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => new Queue<MealItem>(group.Select(row => row.Item)), StringComparer.Ordinal);
        List<MealItemInput> newLines = [];
        foreach (MealItemInput input in added) {
            if (IsManual(input) && input.RecipeId.HasValue && input.ProductId is null &&
                input.ExpectedRecipeRevision is { } revision && snapshots.TryGetValue(revision, out Queue<MealItem>? matches) &&
                matches.TryPeek(out MealItem? snapshot) && snapshot.RecipeId?.Value == input.RecipeId) {
                Result validation = MealItemValidator.Validate(input);
                if (validation.IsFailure) {
                    return validation;
                }
                snapshot.UpdateRecipeServings(RecipeServingQuantity.FromServings(input.Amount));
                removed.Remove(matches.Dequeue());
            } else {
                newLines.Add(input);
            }
        }

        foreach (MealItem item in removed) {
            meal.RemoveItem(item);
        }
        return Add(meal, newLines);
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
                mealItem.ExpectRecipeServing(item.ExpectedRecipeRevision);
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
