using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Images.Service.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Products.Application.Models;
using FoodDiary.Modules.Products.Application.Mappings;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Modules.Products.Application.Commands.CreateProduct;
using FoodDiary.Modules.Products.Application.Commands.DeleteProduct;
using FoodDiary.Modules.Products.Application.Commands.DuplicateProduct;
using FoodDiary.Modules.Products.Application.Commands.UpdateProduct;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Products.Application.Tests;

public partial class ProductsFeatureTests {
    [Theory]
    [InlineData("https://external.example.test/new.jpg", "https://external.example.test/new.jpg")]
    [InlineData("https://example.test/first.jpg", null)]
    [InlineData(" https://example.test/second.jpg ", null)]
    [InlineData(null, null)]
    public async Task ClearingGallery_RetainsOnlyIndependentCoverAsync(string? url, string? expected) {
        var user = User.Create("gallery-change@example.test", "hash");
        var product = Product.Create(user.Id, "Apple", MeasurementUnit.G, 100, 100, 52, 0, 0, 14, 0, 0);
        var first = new ProductImage(ImageAssetId.New(), "https://example.test/first.jpg", 0);
        var second = new ProductImage(ImageAssetId.New(), "https://example.test/second.jpg", 1);
        product.ReplaceImages([first, second]);
        var repository = new SingleProductRepository(product);
        var cleanup = new RecordingCleanupService();
        var handler = new UpdateProductCommandHandler(repository, repository, cleanup, new StubUserRepository(user),
            new RecordingImageAssetAccessService(), ProductTransactionRunner);
        UpdateProductCommand change = CreateUpdateProductCommand(user.Id.Value, product.Id.Value) with {
            ImageAssetId = null,
            ImageAssetIds = null,
            ClearImageAssetId = true,
            ImageUrl = url,
            ExpectedRevision = product.ToModel(isOwnedByCurrentUser: true).Revision,
        };
        ProductModel result = ResultAssert.Success(await handler.Handle(change, CancellationToken.None));
        Assert.Equal(expected, result.ImageUrl);
        Assert.Null(result.ImageAssetId);
        Assert.Empty(product.Images);
        Assert.Equal(new[] { first.ImageAssetId, second.ImageAssetId }.OrderBy(id => id.Value), cleanup.RequestedAssetIds);
    }

    [Theory]
    [InlineData("empty")]
    [InlineData("duplicate")]
    [InlineData("too-many")]
    public async Task Gallery_InvalidSelectionDoesNotCreateOrUpdate(string selection) {
        var user = User.Create("gallery@example.test", "hash");
        var id = Guid.NewGuid();
        Guid[] ids = selection switch {
            "empty" => [Guid.Empty],
            "duplicate" => [id, id],
            _ => [.. Enumerable.Range(0, 6).Select(_ => Guid.NewGuid())],
        };
        var repository = new NoopProductRepository();
        var access = new RecordingImageAssetAccessService();
        var create = new CreateProductCommandHandler(repository, new StubUserRepository(user), access);
        var update = new UpdateProductCommandHandler(repository, repository, new RecordingCleanupService(), new StubUserRepository(user), access, ProductTransactionRunner);

        Result<ProductModel> created = await create.Handle(CreateProductCommand(user.Id.Value) with { ImageAssetIds = ids }, CancellationToken.None);
        Result<ProductModel> updated = await update.Handle(CreateUpdateProductCommand(user.Id.Value, Guid.NewGuid()) with { ImageAssetIds = ids }, CancellationToken.None);

        ResultAssert.Failure(created);
        ResultAssert.Failure(updated);
        Assert.Multiple(
            () => Assert.Equal("Validation.Invalid", created.Error.Code),
            () => Assert.Equal("Validation.Invalid", updated.Error.Code),
            () => Assert.Null(repository.LastAddedProduct),
            () => Assert.All(access.RequestedAssetIds, id => Assert.Null(id)));
    }

    [Fact]
    public async Task UpdateGallery_WhenAccessDenied_PreservesExistingImages() {
        var user = User.Create("gallery@example.test", "hash");
        var product = Product.Create(user.Id, "Apple", MeasurementUnit.G, 100, 100, 52, 0, 0, 14, 0, 0);
        var image = new ProductImage(ImageAssetId.New(), "https://example.test/old.jpg", 0);
        product.ReplaceImages([image]);
        var repository = new SingleProductRepository(product);
        var cleanup = new RecordingCleanupService();
        var deniedId = ImageAssetId.New();
        IImageAssetAccessService access = Substitute.For<IImageAssetAccessService>();
        access.ResolveOptionalAsync(assetId: null, user.Id, Arg.Any<CancellationToken>())
            .Returns(Result.Success<ImageAssetReadModel?>(value: null));
        access.ResolveOptionalAsync(deniedId, user.Id, Arg.Any<CancellationToken>())
            .Returns(Result.Failure<ImageAssetReadModel?>(ImageErrors.Forbidden()));
        var handler = new UpdateProductCommandHandler(repository, repository, cleanup, new StubUserRepository(user), access, ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(CreateUpdateProductCommand(user.Id.Value, product.Id.Value) with { ImageAssetIds = [deniedId.Value] }, CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("Image.Forbidden", result.Error.Code),
            () => Assert.Equal(image.ImageAssetId, Assert.Single(product.Images).ImageAssetId),
            () => Assert.Equal(image.ImageUrl, Assert.Single(product.Images).ImageUrl),
            () => Assert.False(repository.UpdateCalled),
            () => Assert.Empty(cleanup.RequestedAssetIds));
    }

    [Fact]
    public async Task Gallery_ReplacementCleansOnlyRemovedAssetsAndDeletionCleansEachRemainingAssetOnce() {
        var user = User.Create("gallery@example.test", "hash");
        var product = Product.Create(user.Id, "Apple", MeasurementUnit.G, 100, 100, 52, 0, 0, 14, 0, 0);
        var first = new ProductImage(ImageAssetId.New(), "https://example.test/first.jpg", 0);
        var second = new ProductImage(ImageAssetId.New(), "https://example.test/second.jpg", 1);
        var third = ImageAssetId.New();
        product.ReplaceImages([first, second]);
        var repository = new SingleProductRepository(product);
        var cleanup = new RecordingCleanupService();
        RecordingImageAssetAccessService access = new RecordingImageAssetAccessService().WithAsset(second.ImageAssetId, second.ImageUrl).WithAsset(third, "https://example.test/third.jpg");
        var update = new UpdateProductCommandHandler(repository, repository, cleanup, new StubUserRepository(user), access, ProductTransactionRunner);

        Result<ProductModel> result = await update.Handle(CreateUpdateProductCommand(user.Id.Value, product.Id.Value) with {
            ImageAssetIds = [second.ImageAssetId.Value, third.Value],
            ExpectedRevision = product.ToModel(isOwnedByCurrentUser: true).Revision,
        }, CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(new[] { second.ImageAssetId, third }, product.Images.OrderBy(image => image.Position).Select(image => image.ImageAssetId)),
            () => Assert.Equal(second.ImageAssetId, product.ImageAssetId),
            () => Assert.Equal(new[] { first.ImageAssetId }, cleanup.RequestedAssetIds),
            () => Assert.True(repository.UpdateCalled));

        var deleteCleanup = new RecordingCleanupService();
        var delete = new DeleteProductCommandHandler(repository, repository, deleteCleanup, new StubUserRepository(user), ProductTransactionRunner);
        ResultAssert.Success(await delete.Handle(new DeleteProductCommand(user.Id.Value, product.Id.Value), CancellationToken.None));
        Assert.True(repository.DeleteCalled);
        Assert.Equal(new[] { second.ImageAssetId, third }.OrderBy(id => id.Value), deleteCleanup.RequestedAssetIds);
    }

    [Theory]
    [InlineData("clear", "Validation.Invalid")]
    [InlineData("legacy-cover", "Validation.Invalid")]
    [InlineData("url-only", "Validation.Invalid")]
    [InlineData("stale", "Product.RevisionConflict")]
    public async Task Gallery_ReplacementRequiresTheEditorsRevisionBeforeMutation(string operation, string code) {
        var user = User.Create("editor@example.test", "hash");
        var product = Product.Create(user.Id, "Apple", MeasurementUnit.G, 100, 100, 52, 0, 0, 14, 0, 0);
        var first = new ProductImage(ImageAssetId.New(), "https://example.test/first.jpg", 0);
        var added = new ProductImage(ImageAssetId.New(), "https://example.test/added.jpg", 1);
        product.ReplaceImages([first]);
        string? original = product.ToModel(isOwnedByCurrentUser: true).Revision;
        product.ReplaceImages([first, added]);
        var repository = new SingleProductRepository(product);
        var cleanup = new RecordingCleanupService();
        var handler = new UpdateProductCommandHandler(repository, repository, cleanup, new StubUserRepository(user),
            new RecordingImageAssetAccessService(), ProductTransactionRunner);
        UpdateProductCommand change = CreateUpdateProductCommand(user.Id.Value, product.Id.Value) with {
            ImageAssetIds = operation is "legacy-cover" or "url-only" ? null : [],
            ImageUrl = operation is "url-only" ? "https://example.test/old.jpg" : null,
            ClearImageAssetId = operation is "legacy-cover",
            ExpectedRevision = operation is "stale" ? original : null,
            Name = "Older draft",
        };

        Error error = ResultAssert.Failure(await handler.Handle(change, CancellationToken.None));

        Assert.Multiple(
            () => Assert.Equal(code, error.Code),
            () => Assert.Equal("Apple", product.Name),
            () => Assert.Equal(first.ImageUrl, product.ImageUrl),
            () => Assert.Equal(new[] { first.ImageAssetId, added.ImageAssetId }, product.Images.Select(image => image.ImageAssetId)),
            () => Assert.False(repository.UpdateCalled),
            () => Assert.Empty(cleanup.RequestedAssetIds));
    }

    [Fact]
    public async Task DuplicateGallery_PreservesOwnedImageOrder() {
        var user = User.Create("gallery@example.test", "hash");
        var product = Product.Create(user.Id, "Apple", MeasurementUnit.G, 100, 100, 52, 0, 0, 14, 0, 0);
        var first = new ProductImage(ImageAssetId.New(), "https://example.test/first.jpg", 0);
        var second = new ProductImage(ImageAssetId.New(), "https://example.test/second.jpg", 1);
        product.ReplaceImages([second, first]);
        var repository = new SingleProductRepository(product);
        var handler = new DuplicateProductCommandHandler(repository, repository, new StubUserRepository(user));

        Result<ProductModel> result = await handler.Handle(new DuplicateProductCommand(user.Id.Value, product.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Product duplicate = Assert.IsType<Product>(repository.LastAddedProduct);
        Assert.Multiple(
            () => Assert.NotEqual(product.Id, duplicate.Id),
            () => Assert.Equal(new[] { second.ImageAssetId, first.ImageAssetId }, duplicate.Images.OrderBy(image => image.Position).Select(image => image.ImageAssetId)),
            () => Assert.Equal(second.ImageAssetId, duplicate.ImageAssetId),
            () => Assert.Equal(new[] { second.ImageUrl, first.ImageUrl }, result.Value.Images.Select(image => image.ImageUrl), StringComparer.Ordinal));
    }
}
