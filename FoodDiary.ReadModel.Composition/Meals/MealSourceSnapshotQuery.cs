using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.ReadModel.Composition.Recipes;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using FoodDiary.Domain.Primitives;

namespace FoodDiary.ReadModel.Composition.Meals;

public sealed class MealSourceSnapshotQuery(ICompositionReadContext context) : IMealSourceSnapshotQuery {
    public async Task<IReadOnlyList<(ProductId? ProductId, RecipeId? RecipeId)>> GetMatchingLegacySourcesAsync(
        UserId userId, string escapedPattern, int limit, CancellationToken cancellationToken) {
        var matches = await context.MealItems.AsNoTracking()
            .Where(item => item.Meal.UserId == userId && item.SnapshotName == null)
            .Where(item =>
                context.Products.AsNoTracking().Any(product => product.Id == item.ProductId &&
                    (product.UserId == userId || product.Visibility == Visibility.Public) &&
                    EF.Functions.ILike(product.Name, escapedPattern, "\\")) ||
                context.Recipes.AsNoTracking().Any(recipe => recipe.Id == item.RecipeId &&
                    (recipe.UserId == userId || recipe.Visibility == Visibility.Public) &&
                    EF.Functions.ILike(recipe.Name, escapedPattern, "\\")))
            .Select(item => new { item.ProductId, item.RecipeId })
            .Distinct()
            .OrderBy(item => item.ProductId).ThenBy(item => item.RecipeId)
            .Take(limit)
            .ToListAsync(cancellationToken);
        return [.. matches.Select(item => (item.ProductId, item.RecipeId))];
    }

    public async Task<IReadOnlyDictionary<ImageAssetId, string>> GetImageUrlsAsync(
        IReadOnlyCollection<ImageAssetId> imageAssetIds,
        CancellationToken cancellationToken = default) {
        if (imageAssetIds.Count == 0) {
            return new Dictionary<ImageAssetId, string>();
        }
        ImageAssetId[] ids = [.. imageAssetIds];
        return await context.ImageAssets
            .AsNoTracking()
            .Where(asset => ((IEnumerable<ImageAssetId>)ids).Contains(asset.Id))
            .Select(asset => new { asset.Id, asset.Url })
            .ToDictionaryAsync(asset => asset.Id, asset => asset.Url, cancellationToken);
    }

    public async Task<IReadOnlyDictionary<RecipeId, MealRecipeSourceReadModel>> GetLegacyRecipesAsync(
        UserId userId, IReadOnlyCollection<RecipeId> recipeIds, bool forDiary,
        CancellationToken cancellationToken = default) {
        if (recipeIds.Count == 0) {
            return new Dictionary<RecipeId, MealRecipeSourceReadModel>();
        }
        // Day repeat compares the single serving that would be saved. The editor still
        // needs the source recipe's original yield, so only normalize the diary projection.
        if (forDiary) {
            IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot> recipes = await new RecipeNutritionReadService(context)
                .GetAccessibleByIdsAsync(recipeIds, userId, cancellationToken);
            return recipes.ToDictionary(pair => pair.Key, pair => {
                RecipeNutritionSnapshot recipe = pair.Value;
                var serving = RecipeServingSnapshot.FromTotals(recipe.Servings, recipe.TotalCalories, recipe.TotalProteins,
                    recipe.TotalFats, recipe.TotalCarbs, recipe.TotalFiber, recipe.TotalAlcohol, recipe.UnknownNutrients, recipe.TotalGrams);
                return new MealRecipeSourceReadModel(recipe.Name, recipe.ImageUrl, 1, serving.Calories, serving.Proteins,
                    serving.Fats, serving.Carbs, serving.Fiber, serving.Alcohol) {
                    TotalGrams = serving.Grams,
                    UnknownNutrients = serving.UnknownNutrients,
                };
            });
        }
        RecipeId[] ids = [.. recipeIds];
        return await context.Recipes
            .AsNoTracking()
            .Where(recipe => ((IEnumerable<RecipeId>)ids).Contains(recipe.Id) &&
                (recipe.UserId == userId || recipe.Visibility == Visibility.Public))
            .Select(recipe => new {
                recipe.Id,
                recipe.Name,
                recipe.ImageUrl,
                recipe.Servings,
                recipe.TotalCalories,
                recipe.TotalProteins,
                recipe.TotalFats,
                recipe.TotalCarbs,
                recipe.TotalFiber,
                recipe.TotalAlcohol,
            })
            .ToDictionaryAsync(recipe => recipe.Id, recipe => new MealRecipeSourceReadModel(
                recipe.Name, recipe.ImageUrl, recipe.Servings, recipe.TotalCalories,
                recipe.TotalProteins, recipe.TotalFats, recipe.TotalCarbs,
                recipe.TotalFiber, recipe.TotalAlcohol), cancellationToken);
    }
}
