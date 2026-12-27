using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;

namespace FoodDiary.Modules.Recipes.Application.Queries.GetRecentRecipes;

public sealed class GetRecentRecipesQueryHandler(
    RecentRecipeLoader recentRecipeLoader,
    ICurrentUserAccessService currentUserAccessService,
    IReadSnapshotExecutor snapshots,
    IRecipePublicationQueue? publicationQueue = null)
    : IQueryHandler<GetRecentRecipesQuery, Result<IReadOnlyList<RecipeModel>>> {
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 16);

    public async Task<Result<IReadOnlyList<RecipeModel>>> Handle(
        GetRecentRecipesQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<IReadOnlyList<RecipeModel>>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        int recentLimit = Math.Clamp(query.Limit, 1, 50);

        IReadOnlyList<RecipeModel> response = await snapshots.ExecuteAsync(SnapshotBudget,
            token => GetRecentAsync(userId, recentLimit, query.IncludePublic, token), cancellationToken);

        return Result.Success(response);
    }
    private async Task<IReadOnlyList<RecipeModel>> GetRecentAsync(
        UserId userId,
        int limit,
        bool includePublic,
        CancellationToken cancellationToken = default) {
        IReadOnlyList<RecipeOverviewReadItem> items = await recentRecipeLoader.LoadAsync(
            userId,
            limit,
            includePublic,
            cancellationToken);

        RecipeModel[] models = [.. items.Select(item => item.ToModel())];
        IReadOnlyDictionary<RecipeId, RecipePublicationState> states =
            await RecipePublicationDraft.GetOwnedStatesAsync(models, publicationQueue, cancellationToken);
        return [.. models.Select(model => RecipePublicationDraft.WithPublication(model, states))];
    }
}
