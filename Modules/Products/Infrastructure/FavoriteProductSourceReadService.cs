using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Common;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Models;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Products.Infrastructure;

internal sealed class FavoriteProductSourceReadService(IProductOverviewReadService source) : IFavoriteProductSourceReadService {
    public async Task<Result<FavoriteProductSourceModel>> GetAccessibleAsync(ProductId id, UserId userId, CancellationToken cancellationToken = default) {
        IReadOnlyDictionary<ProductId, ProductOverviewReadItem> products =
            await source.GetByIdsWithUsageAsync([id], userId, includePublic: true, cancellationToken);
        ProductOverviewReadItem? item = products.GetValueOrDefault(id);
        return item is null
            ? Result.Failure<FavoriteProductSourceModel>(ProductErrors.NotFound(id.Value))
            : Result.Success(new FavoriteProductSourceModel(
            item.Name,
            item.Brand,
            item.Barcode,
            item.Comment,
            item.ImageUrl,
            item.CaloriesPerBase,
            item.ProteinsPerBase,
            item.FatsPerBase,
            item.CarbsPerBase,
            item.FiberPerBase,
            item.AlcoholPerBase,
            item.QualityScore,
            item.QualityGrade,
            item.IsOwnedByCurrentUser,
            item.BaseUnit,
            item.DefaultPortionAmount) {
                ImageUrls = item.Images.Select(image => image.ImageUrl).ToList(),
                UsdaEnglishName = item.UsdaEnglishName,
            });
    }
}
