using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Services;

internal static class PublicRecipeServings {
    // Always map the anonymous projection. Only the revision used by the diary can vary:
    // a viewer may own a redacted ingredient used to estimate the mass of an unweighed dish.
    public static async Task<IReadOnlyList<PublicRecipeModel>> ProjectAsync(
        IReadOnlyList<RecipeOverviewReadItem> items, Guid? viewerId, IRecipeNutritionReadService nutrition,
        CancellationToken cancellationToken) {
        PublicRecipeModel[] models = [.. items.Select(item => item.ToPublicModel())];
        if (viewerId is not { } viewer || viewer == Guid.Empty) {
            return models;
        }
        RecipeId[] redacted = [.. items.Where(item => item.CookedWeightGrams is null &&
            item.Steps.Any(step => step.Ingredients.Any(ingredient => !ingredient.ProductIsAccessible)))
            .Select(item => item.Id)];
        if (redacted.Length == 0) {
            return models;
        }

        IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot> basis =
            await nutrition.GetAccessibleByIdsAsync(redacted, new UserId(viewer), cancellationToken);
        for (int i = 0; i < items.Count; i++) {
            if (basis.TryGetValue(items[i].Id, out RecipeNutritionSnapshot? snapshot)) {
                models[i] = models[i] with { ServingRevision = snapshot.ServingRevision };
            }
        }
        return models;
    }
}
