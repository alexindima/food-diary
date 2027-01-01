using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;

namespace FoodDiary.Modules.Meals.Application.Services;

public sealed class MealNutritionService(
    IProductNutritionReadService productLookupService,
    IRecipeNutritionReadService recipeLookupService) : IMealNutritionService {

    public Task<Result<MealNutritionSummary>> CalculateAsync(
        Meal meal,
        UserId userId,
        CancellationToken cancellationToken = default) =>
        CalculateCoreAsync(meal, userId, legacySource: null, cancellationToken);

    public Task<Result<MealNutritionSummary>> CalculateLegacyRepeatAsync(
        Meal copy,
        Meal source,
        CancellationToken cancellationToken) =>
        CalculateCoreAsync(copy, source.UserId, source, cancellationToken);

    private async Task<Result<MealNutritionSummary>> CalculateCoreAsync(
        Meal meal,
        UserId userId,
        Meal? legacySource,
        CancellationToken cancellationToken) {
        // A selected legacy recipe has to be verified against the full original totals,
        // including old rows the user did not choose to repeat.
        IEnumerable<MealItem> inputs = legacySource is null ? meal.Items : meal.Items.Concat(legacySource.Items);
        var productIds = inputs
            .Where(i => i.ProductId.HasValue && !i.HasNutritionSnapshot)
            .Select(i => i.ProductId!.Value)
            .Distinct()
            .ToList();

        var recipeIds = inputs
            .Where(i => i.RecipeId.HasValue && !i.HasNutritionSnapshot)
            .Select(i => i.RecipeId!.Value)
            .Distinct()
            .ToList();

        IReadOnlyDictionary<ProductId, ProductNutritionSnapshot> products = await productLookupService.GetAccessibleByIdsAsync(productIds, userId, cancellationToken);
        if (products.Count != productIds.Count) {
            ProductId missingProduct = productIds.First(id => !products.ContainsKey(id));
            return Result.Failure<MealNutritionSummary>(ProductErrors.NotAccessible(missingProduct.Value));
        }

        foreach (MealItem item in inputs) {
            if (!item.HasNutritionSnapshot && item.ProductId is { } id &&
                !products[id].MatchesMeasurement(item.SnapshotProductRevision, item.SnapshotUnit)) {
                return Result.Failure<MealNutritionSummary>(ProductErrors.MeasurementConflict);
            }
        }

        IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot> recipes = await recipeLookupService.GetAccessibleByIdsAsync(recipeIds, userId, cancellationToken);
        if (recipes.Count != recipeIds.Count) {
            RecipeId missingRecipe = recipeIds.First(id => !recipes.ContainsKey(id));
            return Result.Failure<MealNutritionSummary>(RecipeErrors.NotAccessible(missingRecipe.Value));
        }

        if (legacySource is not null && !MatchesLegacySource(meal, legacySource, products, recipes)) {
            return Result.Failure<MealNutritionSummary>(RecipeErrors.ServingConflict);
        }
        foreach (MealItem item in meal.Items) {
            if (!item.HasNutritionSnapshot && item.RecipeId is { } id &&
                (legacySource is null || item.GetExpectedRecipeRevision() is not null) &&
                !string.Equals(item.GetExpectedRecipeRevision(), recipes[id].ServingRevision, StringComparison.Ordinal)) {
                return Result.Failure<MealNutritionSummary>(RecipeErrors.ServingConflict);
            }
        }

        ApplyItemSnapshots(meal, products, recipes);
        MealNutritionSummary summary = MealNutritionCalculator.Calculate(meal, products, recipes);
        return Result.Success(summary);
    }

    // Before recipe snapshots, only the original meal totals were persisted. Check the
    // accessible sources at their original quantities and the diary's two-decimal precision.
    private static bool MatchesLegacySource(
        Meal copy,
        Meal source,
        IReadOnlyDictionary<ProductId, ProductNutritionSnapshot> products,
        IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot> recipes) {
        if (source.UserId != copy.UserId || source.Id == copy.Id ||
            !source.Items.Where(i => !i.HasNutritionSnapshot && i.IsRecipe)
                .Select(i => i.RecipeId!.Value).ToHashSet().SetEquals(recipes.Keys)) {
            return false;
        }
        if (!source.IsNutritionAutoCalculated) {
            // Manual amounts are scaled from the diary and never replaced by calculated totals.
            return true;
        }
        MealNutritionSummary original = MealNutritionCalculator.Calculate(source, products, recipes);
        return Rounded(original.Calories) == source.TotalCalories &&
            Rounded(original.Proteins) == source.TotalProteins &&
            Rounded(original.Fats) == source.TotalFats &&
            Rounded(original.Carbs) == source.TotalCarbs &&
            Rounded(original.Fiber) == source.TotalFiber &&
            Rounded(original.Alcohol) == source.TotalAlcohol;

        static double Rounded(double value) => Math.Round(value, 2, MidpointRounding.ToEven);
    }

    private static void ApplyItemSnapshots(
        Meal meal,
        IReadOnlyDictionary<ProductId, ProductNutritionSnapshot> products,
        IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot> recipes) {
        foreach (MealItem item in meal.Items) {
            if (item.HasNutritionSnapshot) {
                continue;
            }

            if (item.ProductId is { } productId && products.TryGetValue(productId, out ProductNutritionSnapshot? product)) {
                item.ApplyProductSnapshot(
                    product.Name,
                    product.ImageUrl,
                    product.BaseUnit,
                    product.BaseAmount,
                    product.CaloriesPerBase,
                    product.ProteinsPerBase,
                    product.FatsPerBase,
                    product.CarbsPerBase,
                    product.FiberPerBase,
                    product.AlcoholPerBase,
                    product.UnknownNutrients,
                    product.MeasurementRevision);
                continue;
            }

            if (item.RecipeId is { } recipeId && recipes.TryGetValue(recipeId, out RecipeNutritionSnapshot? recipe)) {
                item.ApplyRecipeSnapshot(
                    recipe.Name,
                    recipe.ImageUrl,
                    recipe.Servings,
                    recipe.TotalCalories,
                    recipe.TotalProteins,
                    recipe.TotalFats,
                    recipe.TotalCarbs,
                    recipe.TotalFiber,
                    recipe.TotalAlcohol,
                    recipe.UnknownNutrients,
                    recipe.TotalGrams);
            }
        }
    }
}
