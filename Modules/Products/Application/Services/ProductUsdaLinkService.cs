using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Application.Mappings;
using FoodDiary.Results;
using FoodDiary.Modules.Usda.Contracts.Common;
using FoodDiary.Modules.Products.Application.Abstractions.Common;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Products.Application.Services;

public sealed class ProductUsdaLinkService(
    IProductReadRepository productReader,
    IProductWriteRepository productRepository) : IUsdaProductLinkService {
    public async Task<Result<int?>> GetLinkedFoodAsync(
        ProductId productId,
        UserId userId,
        CancellationToken cancellationToken = default) {
        // An uncached, untracked preflight keeps provider I/O outside the product row lock.
        IReadOnlyDictionary<ProductId, Product> owned = await productReader.GetByIdsAsync(
            [productId], userId, includePublic: false, cancellationToken);
        return owned.TryGetValue(productId, out Product? product)
            ? Result.Success(product.UsdaFdcId)
            : Result.Failure<int?>(ProductErrors.NotAccessible(productId.Value));
    }

    public async Task<Result> LinkAsync(
        ProductId productId,
        UserId userId,
        int fdcId,
        string expectedRevision,
        CancellationToken cancellationToken = default) {
        Product? product = await GetProductAsync(productId, userId, cancellationToken);
        if (product is null) {
            return Result.Failure(ProductErrors.NotAccessible(productId.Value));
        }

        if (product.UsdaFdcId == fdcId) {
            return Result.Success();
        }

        if (!string.Equals(expectedRevision, product.ToModel(isOwnedByCurrentUser: true).Revision, StringComparison.Ordinal)) {
            return Result.Failure(ProductErrors.RevisionConflict);
        }

        product.LinkToUsdaFood(fdcId);
        await productRepository.UpdateAsync(product, cancellationToken);
        return Result.Success();
    }

    public async Task<Result> UnlinkAsync(
        ProductId productId,
        UserId userId,
        string expectedRevision,
        CancellationToken cancellationToken = default) {
        Product? product = await GetProductAsync(productId, userId, cancellationToken);
        if (product is null) {
            return Result.Failure(ProductErrors.NotAccessible(productId.Value));
        }

        if (!string.Equals(expectedRevision, product.ToModel(isOwnedByCurrentUser: true).Revision, StringComparison.Ordinal)) {
            return Result.Failure(ProductErrors.RevisionConflict);
        }

        product.UnlinkUsdaFood();
        await productRepository.UpdateAsync(product, cancellationToken);
        return Result.Success();
    }

    private Task<Product?> GetProductAsync(
        ProductId productId,
        UserId userId,
        CancellationToken cancellationToken) =>
        productRepository.GetByIdForUpdateAsync(
            productId,
            userId,
            includePublic: false,
            cancellationToken);
}
