using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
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
            IReadOnlyList<PublicRecipeModel> models = await PublicRecipeServings.ProjectAsync(items, query.ViewerId, nutrition, token);
            return Result.Success(new PagedResponse<PublicRecipeModel>(models,
                page, limit, (int)Math.Ceiling(total / (double)limit), total));
        }, cancellationToken);
    }
}
