using FoodDiary.Modules.Products.Application.Mappings;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Products.Application.Common;
using FoodDiary.Modules.Products.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Application.Services;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Mediator;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Queries.ReadFavoriteProductOverview;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Models;

namespace FoodDiary.Modules.Products.Application.Queries.GetProductsOverview;

public sealed class GetProductsOverviewQueryHandler(
    IProductOverviewReadService productOverviewReadService,
    RecentProductLoader recentProductLoader,
    ISender sender,
    ICurrentUserAccessService currentUserAccessService,
    IReadSnapshotExecutor snapshots,
    TimeProvider clock)
    : IQueryHandler<GetProductsOverviewQuery, Result<ProductOverviewModel>> {
    private sealed record ProductOverviewOptions(
        UserId UserId,
        int PageNumber,
        int PageSize,
        int RecentLimit,
        int FavoriteLimit,
        ProductType[]? ProductTypes,
        double? CaloriesFrom,
        double? CaloriesTo,
        bool? HasImage,
        ProductCatalogLanguage Language) {
        public ProductQueryFilters ToFilters(GetProductsOverviewQuery query) =>
            new(query.Search, ProductTypes, CaloriesFrom, CaloriesTo, HasImage) {
                Language = Language,
                FavoritesOnly = query.FavoritesOnly,
            };
    }

    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 12);

    public async Task<Result<ProductOverviewModel>> Handle(
        GetProductsOverviewQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<ProductOverviewModel>(userIdResult);
        }

        ProductOverviewOptions options = CreateOptions(query, userIdResult.Value);
        return await snapshots.ExecuteAsync(SnapshotBudget,
            token => ReadAsync(options, query, token), cancellationToken);
    }

    private async Task<Result<ProductOverviewModel>> ReadAsync(
        ProductOverviewOptions options, GetProductsOverviewQuery query, CancellationToken cancellationToken) {
        ProductQueryFilters filters = options.ToFilters(query);
        (IReadOnlyList<ProductOverviewReadItem> items, int totalItems) = await productOverviewReadService.GetPagedAsync(
            options.UserId,
            query.IncludePublic,
            options.PageNumber,
            options.PageSize,
            filters,
            cancellationToken);

        var allProducts = items.ToList();
        IReadOnlyList<ProductOverviewReadItem> recentItems = await GetRecentOverviewItemsAsync(
            options.UserId,
            options.RecentLimit,
            query,
            filters,
            cancellationToken);
        ProductId[] favoriteProductIds = [.. allProducts
            .Select(x => x.Id)
            .Concat(recentItems.Select(x => x.Id))
            .Distinct()];
        FavoriteProductOverviewModel favorites = await sender.Send(new ReadFavoriteProductOverviewQuery(options.UserId, favoriteProductIds, options.FavoriteLimit), cancellationToken);
        var favoritesByProductId = favorites.Items.ToDictionary(ToFavoriteProductId);

        PagedResponse<ProductModel> allPaged = CreatePagedProducts(
            allProducts,
            favoritesByProductId,
            options,
            totalItems);
        ProductModel[] recentResponses = ToProductModels(recentItems, favoritesByProductId);

        return Result.Success(new ProductOverviewModel(recentResponses, allPaged, favorites.Preview, favorites.Total));
    }

    private static ProductId ToFavoriteProductId(FavoriteProductModel favorite) =>
        new(favorite.ProductId);

    private static ProductOverviewOptions CreateOptions(GetProductsOverviewQuery query, UserId userId) {
        ProductType[]? productTypes = ProductEnumFilterParser.ParseMany<ProductType>(query.ProductTypes);

        return new ProductOverviewOptions(
            userId,
            PaginationPolicy.NormalizePage(query.Page),
            PaginationPolicy.NormalizePageSize(query.Limit, defaultPageSize: 1),
            Math.Clamp(query.RecentLimit, 1, 50),
            Math.Clamp(query.FavoriteLimit, 0, 50),
            productTypes is { Length: > 0 } ? productTypes : null,
            query.CaloriesFrom,
            query.CaloriesTo,
            query.HasImage,
            query.Language);
    }

    private static PagedResponse<ProductModel> CreatePagedProducts(
        IReadOnlyList<ProductOverviewReadItem> products,
        IReadOnlyDictionary<ProductId, FavoriteProductModel> favoritesByProductId,
        ProductOverviewOptions options,
        int totalItems) =>
        new(
            ToProductModels(products, favoritesByProductId).ToList(),
            options.PageNumber,
            options.PageSize,
            (int)Math.Ceiling(totalItems / (double)options.PageSize),
            totalItems);

    private static ProductModel[] ToProductModels(
        IEnumerable<ProductOverviewReadItem> products,
        IReadOnlyDictionary<ProductId, FavoriteProductModel> favoritesByProductId) =>
        [.. products.Select(product => ToProductModel(product, favoritesByProductId))];

    private static ProductModel ToProductModel(
        ProductOverviewReadItem product,
        IReadOnlyDictionary<ProductId, FavoriteProductModel> favoritesByProductId) {
        FavoriteProductModel? favorite = favoritesByProductId.GetValueOrDefault(product.Id);
        // Older favorites do not record the measurement revision. Never interpret an old
        // quantity in a potentially different unit after a product edit.
        bool canUsePreference = favorite is { PreferredPortionAmount: > 0 and <= ProductUnitQuantity.MaxValue } &&
            (product.MeasurementRevision == 0 || favorite.CreatedAtUtc > product.ModifiedOnUtc);
        return product.ToModel(favorite is not null, favorite?.Id) with {
            LastPortionAmount = product.LastPortionAmount,
            PreferredPortionAmount = canUsePreference ? favorite?.PreferredPortionAmount : null,
        };
    }

    private async Task<IReadOnlyList<ProductOverviewReadItem>> GetRecentOverviewItemsAsync(
        UserId userId,
        int limit,
        GetProductsOverviewQuery query,
        ProductQueryFilters filters,
        CancellationToken cancellationToken = default) {
        if (!string.IsNullOrWhiteSpace(filters.Search) || filters.FavoritesOnly) {
            return [];
        }

        if (query.RepeatPortionsOnly) {
            if (!query.IncludePublic || filters.ProductTypes is { Count: > 0 } ||
                filters.CaloriesFrom.HasValue || filters.CaloriesTo.HasValue || filters.HasImage.HasValue) {
                return [];
            }

            return await productOverviewReadService.GetRecentPortionsAsync(
                userId, clock.GetUtcNow().UtcDateTime, limit, cancellationToken);
        }

        IReadOnlyList<ProductOverviewReadItem> items = await recentProductLoader.LoadAsync(
            userId,
            limit,
            query.IncludePublic,
            cancellationToken);

        return [.. items.Where(item => MatchesFilters(item, filters))];
    }
    private static bool MatchesFilters(ProductOverviewReadItem product, ProductQueryFilters filters) =>
        (filters.ProductTypes?.Contains(product.ProductType) != false) &&
        (!filters.CaloriesFrom.HasValue || product.CaloriesPerBase >= filters.CaloriesFrom.Value) &&
        (!filters.CaloriesTo.HasValue || product.CaloriesPerBase <= filters.CaloriesTo.Value) &&
        (!filters.HasImage.HasValue || HasImage(product) == filters.HasImage.Value);

    private static bool HasImage(ProductOverviewReadItem product) =>
        product.ImageUrl is not null || product.ImageAssetId is not null;

}
