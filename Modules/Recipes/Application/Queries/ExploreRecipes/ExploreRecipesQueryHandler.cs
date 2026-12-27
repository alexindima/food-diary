using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Application.Contracts.Common.Models;

using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Queries.ExploreRecipes;

public sealed class ExploreRecipesQueryHandler(IRecipeOverviewReadService recipeOverviewReadService, IReadSnapshotExecutor snapshots)
    : IQueryHandler<ExploreRecipesQuery, Result<PagedResponse<RecipeModel>>> {
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 16);

    public async Task<Result<PagedResponse<RecipeModel>>> Handle(
        ExploreRecipesQuery query,
        CancellationToken cancellationToken) {
        int pageNumber = PaginationPolicy.NormalizePage(query.Page);
        int pageSize = PaginationPolicy.NormalizePageSize(query.Limit, defaultPageSize: 1, maxPageSize: 50);

        Result<UserId> currentUserIdResult = ResolveCurrentUserId(query);
        if (currentUserIdResult.IsFailure) {
            return UserIdParser.ToFailure<PagedResponse<RecipeModel>>(currentUserIdResult);
        }

        (IReadOnlyList<RecipeOverviewReadItem> items, int totalItems) = await snapshots.ExecuteAsync(SnapshotBudget,
            token => recipeOverviewReadService.GetExplorePagedAsync(
                currentUserIdResult.Value, pageNumber, pageSize, query.Search, query.Category,
                query.MaxPrepTime, query.SortBy, token), cancellationToken);

        int totalPages = (int)Math.Ceiling(totalItems / (double)pageSize);
        var response = new PagedResponse<RecipeModel>(
            // The public feed does not load the owner's pending changes.
            items.Select(recipe => recipe.ToModel() with { Revision = null }).ToList(),
            pageNumber,
            pageSize,
            totalPages,
            totalItems);

        return Result.Success(response);
    }

    private static Result<UserId> ResolveCurrentUserId(ExploreRecipesQuery query) =>
        query.UserId.HasValue
            ? UserIdParser.Parse(
                query.UserId.Value,
                Errors.Validation.Invalid(nameof(query.UserId), "User id must not be empty."))
            : Result.Success(UserId.Empty);
}
