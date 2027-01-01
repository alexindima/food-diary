using FoodDiary.Modules.Products.Application.Mappings;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Application.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Application.Contracts.Common.Models;

using FoodDiary.Modules.Products.Application.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Mediator;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Queries.ReadFavoriteProductIds;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FavoritePortion = (System.Guid Id, System.DateTime CreatedAtUtc, double? PreferredPortionAmount);

namespace FoodDiary.Modules.Products.Application.Queries.GetProducts;

public sealed class GetProductsQueryHandler(
    IProductOverviewReadService productOverviewReadService,
    ICurrentUserAccessService currentUserAccessService,
    ISender sender,
    IReadSnapshotExecutor snapshots,
    TimeProvider clock)
    : IQueryHandler<GetProductsQuery, Result<PagedResponse<ProductModel>>> {
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 8);

    public async Task<Result<PagedResponse<ProductModel>>> Handle(
        GetProductsQuery query,
        CancellationToken cancellationToken) {
        int pageNumber = PaginationPolicy.NormalizePage(query.Page);
        int pageSize = PaginationPolicy.NormalizePageSize(query.Limit, defaultPageSize: 1);
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<PagedResponse<ProductModel>>(userIdResult);
        }

        return await snapshots.ExecuteAsync(SnapshotBudget,
            token => ReadAsync(userIdResult.Value, query, pageNumber, pageSize, token), cancellationToken);
    }

    private async Task<Result<PagedResponse<ProductModel>>> ReadAsync(
        UserId userId, GetProductsQuery query, int pageNumber, int pageSize, CancellationToken cancellationToken) {
        ProductQueryFilters filters = string.IsNullOrWhiteSpace(query.Barcode)
            ? new ProductQueryFilters(
                query.Search,
                ProductEnumFilterParser.ParseMany<ProductType>(query.ProductTypes),
                query.CaloriesFrom,
                query.CaloriesTo,
                query.HasImage) { Language = query.Language }
            : new ProductQueryFilters(Search: null) { Barcode = query.Barcode.Trim() };

        (IReadOnlyList<ProductOverviewReadItem> items, int totalItems) = await productOverviewReadService.GetPagedAsync(
            userId,
            query.IncludePublic,
            pageNumber,
            pageSize,
            filters with { PortionsAsOfUtc = clock.GetUtcNow().UtcDateTime },
            cancellationToken);

        IReadOnlyDictionary<ProductId, FavoritePortion> favorites = items.Count == 0
            ? new Dictionary<ProductId, FavoritePortion>()
            : await sender.Send(new ReadFavoriteProductIdsQuery(userId, [.. items.Select(product => product.Id)]), cancellationToken);
        int totalPages = (int)Math.Ceiling(totalItems / (double)pageSize);
        var response = new PagedResponse<ProductModel>(
            items.Select(product => favorites.TryGetValue(product.Id, out FavoritePortion favorite)
                ? product.ToFavoriteModel(favorite.Id, favorite.CreatedAtUtc, favorite.PreferredPortionAmount)
                : product.ToModel()).ToList(),
            pageNumber,
            pageSize,
            totalPages,
            totalItems);

        return Result.Success(response);
    }
}
