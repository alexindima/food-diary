using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.RecipeCommunity.Application.Tests.Support;

[ExcludeFromCodeCoverage]
internal sealed class StubRecipeAccessService(UserId? ownerId, Visibility visibility = Visibility.Public) : IRecipeAccessService {
    public Task<RecipeAccessReadItem?> GetAccessibleByIdAsync(
        RecipeId recipeId,
        UserId userId,
        bool includePublic = true,
        CancellationToken cancellationToken = default) {
        cancellationToken.ThrowIfCancellationRequested();
        return Task.FromResult(ownerId is { } owner && (owner == userId || (includePublic && visibility == Visibility.Public))
            ? new RecipeAccessReadItem(recipeId, owner)
            : null);
    }
}
