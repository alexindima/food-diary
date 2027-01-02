using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Mediator;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Queries.ReadFavoriteRecipeOverview;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;

using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.Recipes.Application.Queries.GetRecipesOverview;

public sealed class GetRecipesOverviewQueryHandler(
    IRecipeOverviewReadService recipeOverviewReadService,
    RecentRecipeLoader recentRecipeLoader,
    ISender sender,
    ICurrentUserAccessService currentUserAccessService,
    IReadSnapshotExecutor snapshots,
    IRecipePublicationQueue? publicationQueue = null)
    : IQueryHandler<GetRecipesOverviewQuery, Result<RecipeOverviewModel>> {
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 32);

    private sealed record RecipeOverviewOptions(
        UserId UserId,
        int PageNumber,
        int PageSize,
        int RecentLimit,
        int FavoriteLimit,
        string? Scope,
        bool IncludePublic,
        RecipeQueryFilters Filters);

    public async Task<Result<RecipeOverviewModel>> Handle(
        GetRecipesOverviewQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<RecipeOverviewModel>(userIdResult);
        }

        RecipeOverviewOptions options = CreateOptions(query, userIdResult.Value);
        return await snapshots.ExecuteAsync(SnapshotBudget,
            token => ReadAsync(options, token), cancellationToken);
    }

    private async Task<Result<RecipeOverviewModel>> ReadAsync(
        RecipeOverviewOptions options, CancellationToken cancellationToken) {
        RecipeQueryFilters filters = options.Filters;
        if (options.Scope is "recent") {
            filters = filters with { RecentIds = await recentRecipeLoader.LoadIdsAsync(options.UserId, cancellationToken) };
        }
        (IReadOnlyList<RecipeOverviewReadItem> items, int totalItems) = await recipeOverviewReadService.GetPagedAsync(
            options.UserId,
            options.IncludePublic,
            options.PageNumber,
            options.PageSize,
            filters,
            cancellationToken);

        int mineTotalCount = !options.IncludePublic && !HasFilters(filters) && filters.ExcludedRecipeId is null &&
            filters.RecentIds is null && filters.FavoriteOwnerId is null
            ? totalItems
            : await recipeOverviewReadService.CountOwnedAsync(options.UserId, cancellationToken);
        IReadOnlyList<RecipeOverviewReadItem> recentItems = [];
        if (ShouldLoadPreview(options)) {
            IReadOnlyList<RecipeId> ids = await recentRecipeLoader.LoadIdsAsync(options.UserId, cancellationToken);
            if (ids.Count > 0) {
                (recentItems, _) = await recipeOverviewReadService.GetPagedAsync(
                    options.UserId, options.IncludePublic, 1, options.RecentLimit,
                    filters with { RecentIds = ids, SortBy = "newest" }, cancellationToken);
            }
        }
        RecipeId[] favoriteRecipeIds = [.. items
            .Select(x => x.Id)
            .Concat(recentItems.Select(x => x.Id))
            .Distinct()];
        FavoriteRecipeOverviewModel favorites = await sender.Send(new ReadFavoriteRecipeOverviewQuery(options.UserId,
            favoriteRecipeIds, options.FavoriteLimit), cancellationToken);
        var favoritesByRecipeId = favorites.Items.ToDictionary(ToFavoriteRecipeId);

        RecipeModel[] allModels = ToRecipeModels(items, favoritesByRecipeId);
        RecipeModel[] recentModels = ToRecipeModels(recentItems, favoritesByRecipeId);
        IReadOnlyDictionary<RecipeId, RecipePublicationState> states =
            await RecipePublicationDraft.GetOwnedStatesAsync(allModels.Concat(recentModels), filters.Picker ? null : publicationQueue, cancellationToken);
        var allPaged = new PagedResponse<RecipeModel>(
            allModels.Select(model => RecipePublicationDraft.WithPublication(model, states)).ToList(),
            options.PageNumber,
            options.PageSize,
            (int)Math.Ceiling(totalItems / (double)options.PageSize),
            totalItems);
        RecipeModel[] recentResponses = [.. recentModels.Select(model => RecipePublicationDraft.WithPublication(model, states))];
        return Result.Success(new RecipeOverviewModel(recentResponses, allPaged, favorites.Preview, favorites.Total, mineTotalCount));
    }

    private static bool ShouldLoadPreview(RecipeOverviewOptions options) => options.Scope switch {
        null when options.Filters.Picker => options.PageNumber == 1 && !HasFilters(options.Filters),
        null => string.IsNullOrWhiteSpace(options.Filters.Search),
        "mine" => options.PageNumber == 1 && !HasFilters(options.Filters),
        _ => false,
    };

    private static bool HasFilters(RecipeQueryFilters filters) =>
        !string.IsNullOrWhiteSpace(filters.Search) || filters.Category is not null || filters.MaxTotalTime.HasValue ||
        filters.HasImage.HasValue || filters.Serving is { IsActive: true } ||
        filters.CaloriesFrom.HasValue || filters.CaloriesTo.HasValue;

    private static RecipeId ToFavoriteRecipeId(FavoriteRecipeLinkModel favorite) =>
        new(favorite.RecipeId);

    private static RecipeOverviewOptions CreateOptions(GetRecipesOverviewQuery query, UserId userId) =>
        new(
            userId,
            PaginationPolicy.NormalizePage(query.Page),
            PaginationPolicy.NormalizePageSize(query.Limit, defaultPageSize: 1),
            Math.Clamp(query.RecentLimit, 1, 50),
            query.Picker ? 0 : Math.Clamp(query.FavoriteLimit, 0, 50),
            query.Scope,
            query.Scope is null || query.Picker ? query.IncludePublic && query.Scope is not "mine" : query.Scope is "favorites" or "recent",
            new RecipeQueryFilters(
                query.Search,
                query.Category,
                query.MaxTotalTime,
                query.Scope is null && !query.Picker ? query.CaloriesFrom : null,
                query.Scope is null && !query.Picker ? query.CaloriesTo : null,
                query.HasImage,
                query.SortBy,
                Serving: query.Scope is null && !query.Picker ? null : new RecipeServingFilters(
                    MaxCaloriesPerServing: query.CaloriesTo, MinCaloriesPerServing: query.CaloriesFrom),
                FavoriteOwnerId: query.Scope is "favorites" ? userId : null,
                SearchIngredients: query.Scope is not null && !query.Picker,
                Picker: query.Picker,
                ExcludedRecipeId: query.ExcludedRecipeId is { } id ? new RecipeId(id) : null));

    private static RecipeModel[] ToRecipeModels(
        IEnumerable<RecipeOverviewReadItem> recipes,
        IReadOnlyDictionary<RecipeId, FavoriteRecipeLinkModel> favoritesByRecipeId) =>
        [.. recipes.Select(recipe => ToRecipeModel(recipe, favoritesByRecipeId))];

    private static RecipeModel ToRecipeModel(
        RecipeOverviewReadItem recipe,
        IReadOnlyDictionary<RecipeId, FavoriteRecipeLinkModel> favoritesByRecipeId) {
        FavoriteRecipeLinkModel? favorite = favoritesByRecipeId.GetValueOrDefault(recipe.Id);
        return recipe.ToModel().WithFavorite(favorite);
    }
}
