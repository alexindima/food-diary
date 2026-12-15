using FoodDiary.Modules.Products.Application.Mappings;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Results;
using FoodDiary.Modules.Products.Application.Abstractions.Common;
using FoodDiary.Modules.Products.Application.Services;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Products.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class ProductUsdaLinkServiceTests {
    [Fact]
    public async Task LinkAsync_WhenProductIsAccessible_MutatesAndPersistsOwnedAggregate() {
        Product product = CreateProduct();
        IProductWriteRepository repository = CreateRepository(product);
        var service = new ProductUsdaLinkService(Substitute.For<IProductReadRepository>(), repository);

        Result linked = await service.LinkAsync(product.Id, product.UserId, 171077, product.ToModel(isOwnedByCurrentUser: true).Revision!, CancellationToken.None);

        Assert.True(linked.IsSuccess);
        Assert.Equal(171077, product.UsdaFdcId);
        await repository.Received(1).UpdateAsync(product, CancellationToken.None);
    }

    [Fact]
    public async Task UnlinkAsync_WhenProductIsMissing_DoesNotPersist() {
        IProductWriteRepository repository = CreateRepository(product: null);
        var service = new ProductUsdaLinkService(Substitute.For<IProductReadRepository>(), repository);

        Result unlinked = await service.UnlinkAsync(ProductId.New(), UserId.New(), "revision", CancellationToken.None);

        Assert.Equal("Product.NotAccessible", unlinked.Error.Code);
        await repository.DidNotReceive().UpdateAsync(Arg.Any<Product>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetLinkedFoodAsync_ReturnsWhetherOwnedProductExists() {
        Product product = CreateProduct();

        IProductReadRepository reader = Substitute.For<IProductReadRepository>();
        reader.GetByIdsAsync(Arg.Any<IEnumerable<ProductId>>(), product.UserId, includePublic: false, Arg.Any<CancellationToken>())
            .Returns(new Dictionary<ProductId, Product> { [product.Id] = product });
        var service = new ProductUsdaLinkService(reader, CreateRepository(product));
        Result<int?> accessible = await service.GetLinkedFoodAsync(product.Id, product.UserId, CancellationToken.None);
        Result<int?> missing = await service.GetLinkedFoodAsync(ProductId.New(), product.UserId, CancellationToken.None);

        Assert.True(accessible.IsSuccess);
        Assert.Equal("Product.NotAccessible", missing.Error.Code);
    }

    [Fact]
    public async Task LinkAsync_WhenProductIsMissing_DoesNotPersist() {
        IProductWriteRepository repository = CreateRepository(product: null);
        var service = new ProductUsdaLinkService(Substitute.For<IProductReadRepository>(), repository);

        Result linked = await service.LinkAsync(ProductId.New(), UserId.New(), 171077, "revision", CancellationToken.None);

        Assert.Equal("Product.NotAccessible", linked.Error.Code);
        await repository.DidNotReceive().UpdateAsync(Arg.Any<Product>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task UnlinkAsync_WhenProductIsAccessible_RemovesLinkAndPersists() {
        Product product = CreateProduct();
        product.LinkToUsdaFood(171077);
        IProductWriteRepository repository = CreateRepository(product);
        var service = new ProductUsdaLinkService(Substitute.For<IProductReadRepository>(), repository);

        Result unlinked = await service.UnlinkAsync(product.Id, product.UserId, product.ToModel(isOwnedByCurrentUser: true).Revision!, CancellationToken.None);

        Assert.True(unlinked.IsSuccess);
        Assert.Null(product.UsdaFdcId);
        await repository.Received(1).UpdateAsync(product, CancellationToken.None);
    }

    [Fact]
    public async Task LinkAsync_UsesCurrentProductAfterProviderLookupAndDoesNotRewriteMatchingLink() {
        Product product = CreateProduct();
        IProductWriteRepository repository = CreateRepository(product);
        var service = new ProductUsdaLinkService(Substitute.For<IProductReadRepository>(), repository);
        string seen = product.ToModel(isOwnedByCurrentUser: true).Revision!;
        product.LinkToUsdaFood(171077);

        Result stale = await service.LinkAsync(product.Id, product.UserId, 171078, seen, CancellationToken.None);
        Result retry = await service.LinkAsync(product.Id, product.UserId, 171077, seen, CancellationToken.None);

        Assert.True(stale.IsFailure);
        Assert.True(retry.IsSuccess);
        Assert.Equal(171077, product.UsdaFdcId);
        await repository.DidNotReceive().UpdateAsync(Arg.Any<Product>(), Arg.Any<CancellationToken>());
    }

    private static IProductWriteRepository CreateRepository(Product? product) {
        IProductWriteRepository repository = Substitute.For<IProductWriteRepository>();
        repository
            .GetByIdForUpdateAsync(Arg.Any<ProductId>(), Arg.Any<UserId>(), includePublic: false, Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(product));
        return repository;
    }

    private static Product CreateProduct() =>
        Product.Create(
            UserId.New(),
            "USDA linked product",
            MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 100,
            caloriesPerBase: 80,
            proteinsPerBase: 5,
            fatsPerBase: 2,
            carbsPerBase: 10,
            fiberPerBase: 1,
            alcoholPerBase: 0);
}
