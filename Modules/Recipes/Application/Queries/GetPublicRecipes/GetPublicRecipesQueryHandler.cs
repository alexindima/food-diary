using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Recipes.Application.Queries.GetPublicRecipes;

public sealed class GetPublicRecipesQueryHandler(IRecipeOverviewReadService recipes, IRecipeNutritionReadService nutrition, IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetPublicRecipesQuery, Result<PagedResponse<PublicRecipeModel>>> {
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 16);

    public async Task<Result<PagedResponse<PublicRecipeModel>>> Handle(GetPublicRecipesQuery query, CancellationToken cancellationToken) {
        int page = PaginationPolicy.NormalizePage(query.Page);
        int limit = PaginationPolicy.NormalizePageSize(query.Limit, defaultPageSize: 20, maxPageSize: 50);
        if (query.FavoritesOnly && query.ViewerId.GetValueOrDefault() == Guid.Empty) {
            return Result.Success(new PagedResponse<PublicRecipeModel>([], page, limit, 0, 0));
        }
        // Always project as a public reader, even for the publisher.
        var filters = new RecipeQueryFilters(query.Search, query.Category, query.MaxTotalTime, SortBy: query.SortBy, Language: query.Language,
            Serving: query.Serving, FavoriteOwnerId: query.FavoritesOnly ? new UserId(query.ViewerId.GetValueOrDefault()) : null);
        return await snapshots.ExecuteAsync(SnapshotBudget, async token => {
            (IReadOnlyList<RecipeOverviewReadItem> items, int total) = await recipes.GetPagedAsync(
                UserId.Empty, includePublic: true, page, limit, filters, token);
            var models = items.Select(item => item.ToPublicModel()).ToList();
            // A viewer can own an ingredient that the public card redacts. The diary
            // checks the viewer's serving revision. Read only those revisions in one bounded batch.
            if (query.Serving?.SmartPortions == true && query.ViewerId is { } viewer && viewer != Guid.Empty) {
                RecipeId[] redacted = [.. items.Where(item =>
                    item.Steps.Any(step => step.Ingredients.Any(ingredient => !ingredient.ProductIsAccessible)))
                    .Select(item => item.Id)];
                if (redacted.Length > 0) {
                    IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot> basis =
                        await nutrition.GetAccessibleByIdsAsync(redacted, new UserId(viewer), token);
                    for (int i = 0; i < items.Count; i++) {
                        if (basis.TryGetValue(items[i].Id, out RecipeNutritionSnapshot? snapshot)) {
                            models[i] = models[i] with { ServingRevision = snapshot.ServingRevision };
                        }
                    }
                }
            }
            return Result.Success(new PagedResponse<PublicRecipeModel>(models,
                page, limit, (int)Math.Ceiling(total / (double)limit), total));
        }, cancellationToken);
    }
}
