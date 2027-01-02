using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Common;

public interface IFavoriteProductSourceReadService {
    Task<Result<FavoriteProductSourceModel>> GetAccessibleAsync(ProductId id, UserId userId, int? expectedMeasurementRevision, CancellationToken cancellationToken = default);
}
