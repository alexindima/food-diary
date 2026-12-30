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

    public async Task<Result<MealNutritionSummary>> CalculateAsync(
        Meal meal,
        UserId userId,
        CancellationToken cancellationToken = default) {
        var productIds = meal.Items
            .Where(i => i.ProductId.HasValue && !i.HasNutritionSnapshot)
            .Select(i => i.ProductId!.Value)
            .Distinct()
            .ToList();

        var recipeIds = meal.Items
            .Where(i => i.RecipeId.HasValue && !i.HasNutritionSnapshot)
            .Select(i => i.RecipeId!.Value)
            .Distinct()
            .ToList();

        IReadOnlyDictionary<ProductId, ProductNutritionSnapshot> products = await productLookupService.GetAccessibleByIdsAsync(productIds, userId, cancellationToken);
        if (products.Count != productIds.Count) {
            ProductId missingProduct = productIds.First(id => !products.ContainsKey(id));
            return Result.Failure<MealNutritionSummary>(ProductErrors.NotAccessible(missingProduct.Value));
        }

        foreach (MealItem item in meal.Items) {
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

        foreach (MealItem item in meal.Items) {
            if (!item.HasNutritionSnapshot && item.RecipeId is { } id &&
                !string.Equals(item.GetExpectedRecipeRevision(), recipes[id].ServingRevision, StringComparison.Ordinal)) {
                return Result.Failure<MealNutritionSummary>(RecipeErrors.ServingConflict);
            }
        }

        ApplyItemSnapshots(meal, products, recipes);
        MealNutritionSummary summary = MealNutritionCalculator.Calculate(meal, products, recipes);
        return Result.Success(summary);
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
