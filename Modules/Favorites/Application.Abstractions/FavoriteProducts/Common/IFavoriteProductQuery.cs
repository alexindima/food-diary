using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteProducts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteProducts.Common;

public interface IFavoriteProductQuery {
    Task<IReadOnlyDictionary<ProductId, (Guid Id, DateTime CreatedAtUtc, double? PreferredPortionAmount)>> GetIdsByProductAsync(
        UserId userId, IReadOnlyCollection<ProductId> productIds, CancellationToken cancellationToken = default);

    Task<(IReadOnlyList<FavoriteProductReadModel> Items, int Total)> GetPageReadModelsAsync(UserId userId, int page, int limit, string? search, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<FavoriteProductReadModel>> GetByProductIdsReadModelsAsync(UserId userId, IReadOnlyCollection<ProductId> productIds, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<FavoriteProductReadModel>> GetAllReadModelsAsync(UserId userId, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<FavoriteProductId>> GetAccessibleIdsAsync(
        UserId userId,
        FavoriteProductId? favoriteId = null,
        IReadOnlyCollection<ProductId>? sourceIds = null,
        CancellationToken cancellationToken = default);
}
