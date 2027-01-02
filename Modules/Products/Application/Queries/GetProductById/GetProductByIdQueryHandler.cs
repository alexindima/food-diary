using FoodDiary.Modules.Products.Application.Mappings;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Queries.ReadFavoriteProductIds;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Mediator;
using FavoritePortion = (System.Guid Id, System.DateTime CreatedAtUtc, double? PreferredPortionAmount);
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Application.Common;
using FoodDiary.Modules.Products.Contracts.Models;

using FoodDiary.Modules.Products.Application.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Products.Application.Queries.GetProductById;

public sealed class GetProductByIdQueryHandler(
    IProductOverviewReadService productOverviewReadService,
    ICurrentUserAccessService currentUserAccessService,
    ISender sender,
    IReadSnapshotExecutor snapshots,
    TimeProvider clock)
    : IQueryHandler<GetProductByIdQuery, Result<ProductModel>> {
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 5);

    public async Task<Result<ProductModel>> Handle(
        GetProductByIdQuery query,
        CancellationToken cancellationToken) {
        Result<ProductId> productIdResult = ProductRequiredIdParser.Parse(
            query.ProductId,
            nameof(query.ProductId),
            "Product id must not be empty.",
            value => new ProductId(value));
        if (productIdResult.IsFailure) {
            return ProductRequiredIdParser.ToFailure<ProductModel, ProductId>(productIdResult);
        }

        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<ProductModel>(userIdResult);
        }

        return await snapshots.ExecuteAsync(SnapshotBudget,
            token => ReadAsync(userIdResult.Value, productIdResult.Value, token), cancellationToken);
    }

    private async Task<Result<ProductModel>> ReadAsync(UserId userId, ProductId productId, CancellationToken cancellationToken) {
        ProductOverviewReadItem? product = await productOverviewReadService.GetDetailAsync(
            productId, userId, clock.GetUtcNow().UtcDateTime, cancellationToken);
        if (product is null) {
            return Result.Failure<ProductModel>(ProductErrors.NotAccessible(productId.Value));
        }

        IReadOnlyDictionary<ProductId, FavoritePortion> favorites = await sender.Send(new ReadFavoriteProductIdsQuery(userId, [productId]), cancellationToken);
        return Result.Success(favorites.TryGetValue(productId, out FavoritePortion favorite)
            ? product.ToFavoriteModel(favorite.Id, favorite.PreferredPortionAmount)
            : product.ToModel());
    }
}
