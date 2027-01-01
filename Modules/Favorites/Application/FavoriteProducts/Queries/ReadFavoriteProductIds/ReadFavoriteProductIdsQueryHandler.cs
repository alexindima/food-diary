using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteProducts.Common;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Queries.ReadFavoriteProductIds;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Favorites.Application.FavoriteProducts.Queries.ReadFavoriteProductIds;

public sealed class ReadFavoriteProductIdsQueryHandler(IFavoriteProductQuery queries)
    : IQueryHandler<ReadFavoriteProductIdsQuery, IReadOnlyDictionary<ProductId, (Guid Id, DateTime CreatedAtUtc, double? PreferredPortionAmount)>> {
    public Task<IReadOnlyDictionary<ProductId, (Guid Id, DateTime CreatedAtUtc, double? PreferredPortionAmount)>> Handle(
        ReadFavoriteProductIdsQuery request, CancellationToken cancellationToken) =>
        queries.GetIdsByProductAsync(request.UserId, request.ProductIds, cancellationToken);
}
