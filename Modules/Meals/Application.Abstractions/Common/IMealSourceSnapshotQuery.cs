using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Common;

public interface IMealSourceSnapshotQuery {
    Task<IReadOnlyList<(ProductId? ProductId, RecipeId? RecipeId)>> GetMatchingLegacySourcesAsync(
        UserId userId, string escapedPattern, int limit, CancellationToken cancellationToken);

    Task<IReadOnlyDictionary<ImageAssetId, string>> GetImageUrlsAsync(
        IReadOnlyCollection<ImageAssetId> imageAssetIds,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyDictionary<RecipeId, MealRecipeSourceReadModel>> GetLegacyRecipesAsync(
        UserId userId, IReadOnlyCollection<RecipeId> recipeIds, bool forDiary,
        CancellationToken cancellationToken = default);
}
