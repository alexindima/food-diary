using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.RecentItems.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Mediator;
using FoodDiary.Modules.RecentItems.Contracts.Queries.ReadRecentRecipes;

namespace FoodDiary.Modules.Recipes.Application.Services;

public sealed class RecentRecipeLoader(ISender sender) {
    // Read only the retained keys (at most 100 per type). Inaccessible or filtered
    // recipes must not consume a slot in the requested page or preview.
    public async Task<IReadOnlyList<RecipeId>> LoadIdsAsync(UserId userId, CancellationToken cancellationToken) {
        IReadOnlyList<RecentRecipeUsage> recents = await sender.Send(new ReadRecentRecipesQuery(userId, 100), cancellationToken);
        return [.. recents.Select(recent => recent.RecipeId)];
    }
}
