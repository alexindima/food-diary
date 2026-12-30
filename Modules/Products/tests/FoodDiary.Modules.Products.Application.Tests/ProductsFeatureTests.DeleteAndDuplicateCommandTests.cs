using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Results;
using FoodDiary.Modules.Products.Application.Commands.DeleteProduct;
using FoodDiary.Modules.Products.Application.Commands.DuplicateProduct;
using FoodDiary.Modules.Products.Application.Abstractions.Common;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Application.Models;

namespace FoodDiary.Modules.Products.Application.Tests;

public partial class ProductsFeatureTests {

    [Fact]
    public async Task DeleteProductCommandHandler_WithMissingUserId_ReturnsInvalidToken() {
        var handler = new DeleteProductCommandHandler(
            new NoopProductRepository(),
            new NoopProductRepository(),
            new RecordingCleanupService(),
            new StubUserRepository(User.Create("delete-product-invalid-token@example.com", "hash")),
            ProductTransactionRunner);

        Result result = await handler.Handle(
            new DeleteProductCommand(UserId: null, ProductId.New().Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task DeleteProductCommandHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("delete-product-deleted-user@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var repository = new NoopProductRepository();
        var handler = new DeleteProductCommandHandler(
            repository,
            repository,
            new RecordingCleanupService(),
            new StubUserRepository(user),
            ProductTransactionRunner);

        Result result = await handler.Handle(
            new DeleteProductCommand(user.Id.Value, ProductId.New().Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task DeleteProductCommandHandler_WhenProductMissing_ReturnsNotAccessible() {
        var user = User.Create("delete-product-missing@example.com", "hash");
        var repository = new NoopProductRepository();
        var handler = new DeleteProductCommandHandler(
            repository,
            repository,
            new RecordingCleanupService(),
            new StubUserRepository(user),
            ProductTransactionRunner);

        Result result = await handler.Handle(
            new DeleteProductCommand(user.Id.Value, ProductId.New().Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Product.NotAccessible", result.Error.Code);
    }

    [Fact]
    public async Task DeleteProductCommandHandler_WhenProductIsUsed_ReturnsValidationFailure() {
        var user = User.Create("delete-product-used@example.com", "hash");
        var product = Product.Create(
            user.Id,
            name: "Apple",
            baseUnit: MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 100,
            caloriesPerBase: 52,
            proteinsPerBase: 0.3,
            fatsPerBase: 0.2,
            carbsPerBase: 14,
            fiberPerBase: 2.4,
            alcoholPerBase: 0,
            visibility: Visibility.Private);
        SetProductUsageCollections(product, mealItemsCount: 1, recipeIngredientsCount: 0);
        var repository = new SingleProductRepository(product);
        var cleanup = new RecordingCleanupService();
        var handler = new DeleteProductCommandHandler(repository, repository, cleanup, new StubUserRepository(user), ProductTransactionRunner);

        Result result = await handler.Handle(new DeleteProductCommand(user.Id.Value, product.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.False(repository.DeleteCalled);
        Assert.Empty(cleanup.RequestedAssetIds);
    }

    [Fact]
    public async Task DeleteProductCommandHandler_WhenCleanupFails_StillDeletesProductAndReturnsSuccess() {
        var userId = UserId.New();
        var assetId = ImageAssetId.New();
        var product = Product.Create(
            userId,
            name: "Apple",
            baseUnit: MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 100,
            caloriesPerBase: 52,
            proteinsPerBase: 0.3,
            fatsPerBase: 0.2,
            carbsPerBase: 14,
            fiberPerBase: 2.4,
            alcoholPerBase: 0,
            imageAssetId: assetId,
            visibility: Visibility.Private);

        var repository = new SingleProductRepository(product);
        var cleanup = new RecordingCleanupService("storage_error");
        var handler = new DeleteProductCommandHandler(repository, repository, cleanup, new StubUserRepository(User.Create("user@example.com", "hash")), ProductTransactionRunner);

        Result result = await handler.Handle(new DeleteProductCommand(userId.Value, product.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(repository.GetByIdForUpdateCalled);
        Assert.True(repository.DeleteCalled);
        Assert.Equal([assetId], cleanup.RequestedAssetIds);
    }

    [Fact]
    public async Task DeleteProductCommandHandler_WithEmptyProductId_ReturnsValidationFailure() {
        var handler = new DeleteProductCommandHandler(
            new NoopProductRepository(),
            new NoopProductRepository(),
            new RecordingCleanupService(),
            new StubUserRepository(User.Create("user@example.com", "hash")),
            ProductTransactionRunner);

        Result result = await handler.Handle(
            new DeleteProductCommand(Guid.NewGuid(), Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("ProductId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task DuplicateProductCommandHandler_WithEmptyProductId_ReturnsValidationFailure() {
        var repository = new NoopProductRepository();
        var handler = new DuplicateProductCommandHandler(
            repository,
            repository,
            new StubUserRepository(User.Create("duplicate-product-empty-id@example.com", "hash")));

        Result<ProductModel> result = await handler.Handle(
            new DuplicateProductCommand(Guid.NewGuid(), Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("ProductId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task DuplicateProductCommandHandler_WithMissingUserId_ReturnsInvalidToken() {
        var repository = new NoopProductRepository();
        var handler = new DuplicateProductCommandHandler(
            repository,
            repository,
            new StubUserRepository(User.Create("duplicate-product-missing-user@example.com", "hash")));

        Result<ProductModel> result = await handler.Handle(
            new DuplicateProductCommand(UserId: null, ProductId.New().Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task DuplicateProductCommandHandler_WhenOriginalMissing_ReturnsNotAccessible() {
        var user = User.Create("duplicate-product-missing-original@example.com", "hash");
        var repository = new NoopProductRepository();
        var handler = new DuplicateProductCommandHandler(repository, repository, new StubUserRepository(user));

        Result<ProductModel> result = await handler.Handle(
            new DuplicateProductCommand(user.Id.Value, ProductId.New().Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Product.NotAccessible", result.Error.Code);
    }

    [Fact]
    public async Task DuplicateProductCommandHandler_WhenCachedPublicProductIsNoLongerAccessible_DoesNotCopyIt() {
        var user = User.Create("duplicate-product-cache@example.com", "hash");
        IProductReadRepository reads = Substitute.For<IProductReadRepository>();
        IProductWriteRepository writes = Substitute.For<IProductWriteRepository>();
        var cached = Product.Create(UserId.New(), "Formerly public", MeasurementUnit.G, 100,
            defaultPortionAmount: null, 100, 2, 3, 4, 0, 0, visibility: Visibility.Public);
        ProductId productId = cached.Id;
        Dictionary<ProductId, Product> noAccessibleProducts = [];
        reads.GetByIdAsync(productId, user.Id, includePublic: true, Arg.Any<CancellationToken>()).Returns(cached);
        reads.GetByIdsAsync(Arg.Is<IEnumerable<ProductId>>(ids => ids.Contains(productId)), user.Id, includePublic: true,
            Arg.Any<CancellationToken>()).Returns(noAccessibleProducts);
        var handler = new DuplicateProductCommandHandler(reads, writes, new StubUserRepository(user));

        Result<ProductModel> result = await handler.Handle(new DuplicateProductCommand(user.Id.Value, productId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Product.NotAccessible", result.Error.Code);
        await writes.DidNotReceiveWithAnyArgs().AddAsync(default!, default);
    }

    [Fact]
    public async Task DuplicateProductCommandHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("duplicate-product-deleted@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var repository = new NoopProductRepository();
        var handler = new DuplicateProductCommandHandler(repository, repository, new StubUserRepository(user));

        Result<ProductModel> result = await handler.Handle(
            new DuplicateProductCommand(user.Id.Value, ProductId.New().Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Theory]
    [InlineData(Visibility.Private)]
    [InlineData(Visibility.Public)]
    public async Task DuplicateProductCommandHandler_WithOwnCover_PreservesManagedAsset(Visibility visibility) {
        var user = User.Create("duplicate-product@example.com", "hash");
        var original = Product.Create(
            user.Id,
            name: "Greek Yogurt",
            baseUnit: MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 150,
            caloriesPerBase: 73,
            proteinsPerBase: 9.5,
            fatsPerBase: 2.1,
            carbsPerBase: 3.8,
            fiberPerBase: 0,
            alcoholPerBase: 0,
            barcode: "4601234567890",
            brand: "MilkCo",
            category: "Dairy",
            description: "High protein yogurt",
            comment: "Original note",
            imageUrl: "https://cdn.test/yogurt.png",
            imageAssetId: ImageAssetId.New(),
            visibility: visibility);

        var repository = new SingleProductRepository(original);
        var handler = new DuplicateProductCommandHandler(repository, repository, new StubUserRepository(user));

        Result<ProductModel> result = await handler.Handle(new DuplicateProductCommand(user.Id.Value, original.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(repository.LastAddedProduct);
        Assert.NotEqual(original.Id, repository.LastAddedProduct.Id);
        Assert.Equal(original.Name, repository.LastAddedProduct.Name);
        Assert.Equal(original.Barcode, repository.LastAddedProduct.Barcode);
        Assert.Equal("Original note", repository.LastAddedProduct.Comment);
        Assert.Equal(original.ImageUrl, repository.LastAddedProduct.ImageUrl);
        Assert.Equal(original.ImageAssetId, repository.LastAddedProduct.ImageAssetId);
        Assert.Equal(user.Id, repository.LastAddedProduct.UserId);
        Assert.Equal(visibility, original.Visibility);
        Assert.Equal(Visibility.Private, repository.LastAddedProduct.Visibility);
        Assert.Equal(nameof(Visibility.Private), result.Value.Visibility);
        Assert.Equal(0, result.Value.UsageCount);
        Assert.True(result.Value.IsOwnedByCurrentUser);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task DuplicateProductCommandHandler_WithAnotherUsersPublicProduct_StripsCommentAndManagedImages(bool managed) {
        var owner = User.Create("duplicate-public-owner@example.com", "hash");
        var currentUser = User.Create("duplicate-public-reader@example.com", "hash");
        var original = Product.Create(
            owner.Id,
            name: "Public yogurt",
            baseUnit: MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 100,
            caloriesPerBase: 73,
            proteinsPerBase: 9.5,
            fatsPerBase: 2.1,
            carbsPerBase: 3.8,
            fiberPerBase: 0,
            alcoholPerBase: 0,
            comment: "Owner-only note",
            imageUrl: "https://cdn.test/public.png",
            imageAssetId: managed ? ImageAssetId.New() : null,
            visibility: Visibility.Public);

        var repository = new SingleProductRepository(original);
        var handler = new DuplicateProductCommandHandler(repository, repository, new StubUserRepository(currentUser));

        Result<ProductModel> result = await handler.Handle(
            new DuplicateProductCommand(currentUser.Id.Value, original.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(repository.LastAddedProduct);
        Assert.Null(repository.LastAddedProduct.Comment);
        Assert.Null(repository.LastAddedProduct.ImageAssetId);
        Assert.Equal(Visibility.Public, original.Visibility);
        Assert.Equal(Visibility.Private, repository.LastAddedProduct.Visibility);
        Assert.Equal(nameof(Visibility.Private), result.Value.Visibility);
        Assert.Equal(managed ? null : original.ImageUrl, repository.LastAddedProduct.ImageUrl);
        Assert.Equal(repository.LastAddedProduct.ImageUrl, result.Value.ImageUrl);
        Assert.Null(result.Value.Comment);
    }

}
