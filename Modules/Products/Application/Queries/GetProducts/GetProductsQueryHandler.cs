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

namespace FoodDiary.Modules.Products.Application.Queries.GetProducts;

public sealed class GetProductsQueryHandler(
    IProductOverviewReadService productOverviewReadService,
    ICurrentUserAccessService currentUserAccessService,
    ISender sender,
    IReadSnapshotExecutor snapshots)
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
        ProductType[]? productTypes = ProductEnumFilterParser.ParseMany<ProductType>(query.ProductTypes);

        (IReadOnlyList<ProductOverviewReadItem> items, int totalItems) = await productOverviewReadService.GetPagedAsync(
            userId,
            query.IncludePublic,
            pageNumber,
            pageSize,
            new ProductQueryFilters(
                query.Search,
                productTypes,
                query.CaloriesFrom,
                query.CaloriesTo,
                query.HasImage) { Language = query.Language },
            cancellationToken);

        IReadOnlyDictionary<ProductId, Guid> favorites = items.Count == 0
            ? new Dictionary<ProductId, Guid>()
            : await sender.Send(new ReadFavoriteProductIdsQuery(userId, [.. items.Select(product => product.Id)]), cancellationToken);
        int totalPages = (int)Math.Ceiling(totalItems / (double)pageSize);
        var response = new PagedResponse<ProductModel>(
            items.Select(product => {
                bool isFavorite = favorites.TryGetValue(product.Id, out Guid favoriteId);
                return product.ToModel(isFavorite, isFavorite ? favoriteId : null);
            }).ToList(),
            pageNumber,
            pageSize,
            totalPages,
            totalItems);

        return Result.Success(response);
    }
}
