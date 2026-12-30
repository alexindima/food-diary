using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Domain.Primitives;
using FoodDiary.Results;
using FoodDiary.Modules.Products.Application.Commands.UpdateProduct;
using FoodDiary.Modules.Products.Application.Mappings;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Application.Models;

namespace FoodDiary.Modules.Products.Application.Tests;

public partial class ProductsFeatureTests {

    [Fact]
    public async Task UpdateProductCommandHandler_WhenCleanupFails_StillReturnsSuccessAndUpdatesProduct() {
        var userId = UserId.New();
        var oldAssetId = ImageAssetId.New();
        var newAssetId = ImageAssetId.New();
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
            imageAssetId: oldAssetId,
            visibility: Visibility.Private);

        var repository = new SingleProductRepository(product);
        var cleanup = new RecordingCleanupService("storage_error");
        var handler = new UpdateProductCommandHandler(repository, repository, cleanup, new StubUserRepository(User.Create("user@example.com", "hash")), AllowImageAssetAccessService.Instance, ProductTransactionRunner);

        var command = new UpdateProductCommand(
            userId.Value,
            product.Id.Value,
            Barcode: null,
            ClearBarcode: false,
            Name: null,
            Brand: null,
            ClearBrand: false,
            ProductType: null,
            Category: null,
            ClearCategory: false,
            Description: null,
            ClearDescription: false,
            Comment: null,
            ClearComment: false,
            ImageUrl: null,
            ClearImageUrl: false,
            ImageAssetId: newAssetId.Value,
            ClearImageAssetId: false,
            BaseUnit: null,
            BaseAmount: null,
            DefaultPortionAmount: null,
            CaloriesPerBase: null,
            ProteinsPerBase: null,
            FatsPerBase: null,
            CarbsPerBase: null,
            FiberPerBase: null,
            AlcoholPerBase: null,
            Visibility: null);

        Result<ProductModel> result = await handler.Handle(command, CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(repository.GetByIdForUpdateCalled);
        Assert.True(repository.UpdateCalled);
        Assert.Equal(newAssetId, product.ImageAssetId);
        Assert.Equal([oldAssetId], cleanup.RequestedAssetIds);
    }

    [Fact]
    public async Task UpdateProductCommandHandler_WithAllUpdateSections_AppliesChangesAndCleansOldAsset() {
        var user = User.Create("update-product-all@example.com", "hash");
        var oldAssetId = ImageAssetId.New();
        var newAssetId = ImageAssetId.New();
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
            barcode: "111",
            brand: "Old brand",
            productType: ProductType.Fruit,
            category: "Fruit",
            description: "Old description",
            comment: "Old comment",
            imageUrl: "https://cdn.example/old.jpg",
            imageAssetId: oldAssetId,
            visibility: Visibility.Private);
        var repository = new SingleProductRepository(product);
        var cleanup = new RecordingCleanupService();
        var handler = new UpdateProductCommandHandler(
            repository,
            repository,
            cleanup,
            new StubUserRepository(user),
            new RecordingImageAssetAccessService()
                .WithAsset(newAssetId, "https://cdn.example/new.jpg"),
            ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(
            CreateFullProductUpdateCommand(user.Id.Value, product.Id.Value, newAssetId.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(repository.UpdateCalled);
        Assert.Equal("Updated apple", result.Value.Name);
        Assert.Equal("222", result.Value.Barcode);
        Assert.Null(result.Value.Brand);
        Assert.Null(result.Value.Category);
        Assert.Equal("Fresh description", result.Value.Description);
        Assert.Null(result.Value.Comment);
        Assert.Equal(newAssetId.Value, result.Value.ImageAssetId);
        Assert.Equal("https://cdn.example/new.jpg", result.Value.ImageUrl);
        Assert.Equal(nameof(MeasurementUnit.Pcs), result.Value.BaseUnit);
        Assert.Equal(2, result.Value.DefaultPortionAmount);
        Assert.Equal(80, result.Value.CaloriesPerBase);
        Assert.Equal(nameof(Visibility.Public), result.Value.Visibility);
        Assert.Equal([oldAssetId], cleanup.RequestedAssetIds);
    }

    [Fact]
    public async Task UpdateProductCommandHandler_WithEmptyImageAssetId_ReturnsValidationFailure() {
        var userId = UserId.New();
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
            visibility: Visibility.Private);

        var repository = new SingleProductRepository(product);
        var handler = new UpdateProductCommandHandler(
            repository,
            repository,
            new RecordingCleanupService(),
            new StubUserRepository(User.Create("user@example.com", "hash")),
            AllowImageAssetAccessService.Instance,
            ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(
            new UpdateProductCommand(
                userId.Value,
                product.Id.Value,
                Barcode: null,
                ClearBarcode: false,
                Name: null,
                Brand: null,
                ClearBrand: false,
                ProductType: null,
                Category: null,
                ClearCategory: false,
                Description: null,
                ClearDescription: false,
                Comment: null,
                ClearComment: false,
                ImageUrl: null,
                ClearImageUrl: false,
                ImageAssetId: Guid.Empty,
                ClearImageAssetId: false,
                BaseUnit: null,
                BaseAmount: null,
                DefaultPortionAmount: null,
                CaloriesPerBase: null,
                ProteinsPerBase: null,
                FatsPerBase: null,
                CarbsPerBase: null,
                FiberPerBase: null,
                AlcoholPerBase: null,
                Visibility: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("ImageAssetId", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task UpdateProductCommandHandler_WithEmptyProductId_ReturnsValidationFailure() {
        var handler = new UpdateProductCommandHandler(
            new NoopProductRepository(),
            new NoopProductRepository(),
            new RecordingCleanupService(),
            new StubUserRepository(User.Create("user@example.com", "hash")),
            AllowImageAssetAccessService.Instance,
            ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(
            new UpdateProductCommand(
                Guid.NewGuid(),
                Guid.Empty,
                Barcode: null,
                ClearBarcode: false,
                Name: null,
                Brand: null,
                ClearBrand: false,
                ProductType: null,
                Category: null,
                ClearCategory: false,
                Description: null,
                ClearDescription: false,
                Comment: null,
                ClearComment: false,
                ImageUrl: null,
                ClearImageUrl: false,
                ImageAssetId: null,
                ClearImageAssetId: false,
                BaseUnit: null,
                BaseAmount: null,
                DefaultPortionAmount: null,
                CaloriesPerBase: null,
                ProteinsPerBase: null,
                FatsPerBase: null,
                CarbsPerBase: null,
                FiberPerBase: null,
                AlcoholPerBase: null,
                Visibility: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("ProductId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task UpdateProductCommandHandler_WithInvalidProductType_ReturnsValidationFailure() {
        var user = User.Create("update-product-invalid-type@example.com", "hash");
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
        var repository = new SingleProductRepository(product);
        var handler = new UpdateProductCommandHandler(
            repository,
            repository,
            new RecordingCleanupService(),
            new StubUserRepository(user),
            AllowImageAssetAccessService.Instance,
            ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(
            new UpdateProductCommand(
                user.Id.Value,
                product.Id.Value,
                Barcode: null,
                ClearBarcode: false,
                Name: null,
                Brand: null,
                ClearBrand: false,
                ProductType: "NotAProductType",
                Category: null,
                ClearCategory: false,
                Description: null,
                ClearDescription: false,
                Comment: null,
                ClearComment: false,
                ImageUrl: null,
                ClearImageUrl: false,
                ImageAssetId: null,
                ClearImageAssetId: false,
                BaseUnit: null,
                BaseAmount: null,
                DefaultPortionAmount: null,
                CaloriesPerBase: null,
                ProteinsPerBase: null,
                FatsPerBase: null,
                CarbsPerBase: null,
                FiberPerBase: null,
                AlcoholPerBase: null,
                Visibility: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.False(repository.UpdateCalled);
    }

    [Fact]
    public async Task UpdateProductCommandHandler_WithMissingUserId_ReturnsInvalidToken() {
        var handler = new UpdateProductCommandHandler(
            new NoopProductRepository(),
            new NoopProductRepository(),
            new RecordingCleanupService(),
            new StubUserRepository(User.Create("user@example.com", "hash")),
            AllowImageAssetAccessService.Instance,
            ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(
            CreateUpdateProductCommand(userId: null, ProductId.New().Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task UpdateProductCommandHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("update-product-deleted-user@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var handler = new UpdateProductCommandHandler(
            new NoopProductRepository(),
            new NoopProductRepository(),
            new RecordingCleanupService(),
            new StubUserRepository(user),
            AllowImageAssetAccessService.Instance,
            ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(
            CreateUpdateProductCommand(user.Id.Value, ProductId.New().Value, name: "Updated"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Theory]
    [InlineData("Cup")]
    [InlineData("999")]
    public async Task UpdateProductCommandHandler_WithInvalidBaseUnit_ReturnsValidationFailure(string baseUnit) {
        var user = User.Create("update-product-invalid-unit@example.com", "hash");
        var handler = new UpdateProductCommandHandler(
            new NoopProductRepository(),
            new NoopProductRepository(),
            new RecordingCleanupService(),
            new StubUserRepository(user),
            AllowImageAssetAccessService.Instance,
            ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(
            CreateUpdateProductCommand(user.Id.Value, ProductId.New().Value, baseUnit: baseUnit),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("BaseUnit", result.Error.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("Hidden")]
    [InlineData("999")]
    public async Task UpdateProductCommandHandler_WithInvalidVisibility_ReturnsValidationFailure(string visibility) {
        var user = User.Create("update-product-invalid-visibility@example.com", "hash");
        var handler = new UpdateProductCommandHandler(
            new NoopProductRepository(),
            new NoopProductRepository(),
            new RecordingCleanupService(),
            new StubUserRepository(user),
            AllowImageAssetAccessService.Instance,
            ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(
            CreateUpdateProductCommand(user.Id.Value, ProductId.New().Value, visibility: visibility),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("Visibility", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task UpdateProductCommandHandler_ToStricterUnitWithExistingNutritionAboveLimit_ReturnsValidationFailure() {
        var user = User.Create("update-product-stricter-unit@example.com", "hash");
        var product = Product.Create(
            user.Id,
            name: "Large piece",
            baseUnit: MeasurementUnit.Pcs,
            baseAmount: 1,
            defaultPortionAmount: 1,
            caloriesPerBase: Product.MaxWeightOrVolumeCaloriesPerBase + 1,
            proteinsPerBase: 0,
            fatsPerBase: 0,
            carbsPerBase: 0,
            fiberPerBase: 0,
            alcoholPerBase: 0,
            visibility: Visibility.Private);
        var repository = new SingleProductRepository(product);
        var handler = new UpdateProductCommandHandler(
            repository,
            repository,
            new RecordingCleanupService(),
            new StubUserRepository(user),
            AllowImageAssetAccessService.Instance,
            ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(
            CreateUpdateProductCommand(user.Id.Value, product.Id.Value, baseUnit: "g") with {
                BaseAmount = 100,
            },
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains(nameof(UpdateProductCommand.CaloriesPerBase), result.Error.Message, StringComparison.Ordinal);
        Assert.False(repository.UpdateCalled);
    }

    [Fact]
    public async Task UpdateProductCommandHandler_ToStricterUnitWithValidReplacementNutrition_UpdatesAtomically() {
        var user = User.Create("update-product-atomic-unit@example.com", "hash");
        var product = Product.Create(
            user.Id,
            name: "Large piece",
            baseUnit: MeasurementUnit.Pcs,
            baseAmount: 1,
            defaultPortionAmount: 1,
            caloriesPerBase: Product.MaxPieceCaloriesPerBase,
            proteinsPerBase: Product.MaxPieceNutrientPerBase,
            fatsPerBase: 0,
            carbsPerBase: 0,
            fiberPerBase: 0,
            alcoholPerBase: 0,
            visibility: Visibility.Private);
        var repository = new SingleProductRepository(product);
        var handler = new UpdateProductCommandHandler(
            repository,
            repository,
            new RecordingCleanupService(),
            new StubUserRepository(user),
            AllowImageAssetAccessService.Instance,
            ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(
            CreateUpdateProductCommand(user.Id.Value, product.Id.Value, baseUnit: "g") with {
                BaseAmount = 100,
                DefaultPortionAmount = 100,
                CaloriesPerBase = 500,
                ProteinsPerBase = 50,
                FatsPerBase = 0,
                CarbsPerBase = 0,
                FiberPerBase = 0,
                AlcoholPerBase = 0,
            },
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.True(repository.UpdateCalled),
            () => Assert.Equal(MeasurementUnit.G, product.BaseUnit),
            () => Assert.Equal(100, product.BaseAmount),
            () => Assert.Equal(100, product.DefaultPortionAmount),
            () => Assert.Equal(500, product.CaloriesPerBase),
            () => Assert.Equal(50, product.ProteinsPerBase));
    }

    [Fact]
    public async Task UpdateProductCommandHandler_WithNonCanonicalBaseAmountForCurrentUnit_ReturnsValidationFailure() {
        var user = User.Create("update-product-base-amount@example.com", "hash");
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
        var repository = new SingleProductRepository(product);
        var handler = new UpdateProductCommandHandler(
            repository,
            repository,
            new RecordingCleanupService(),
            new StubUserRepository(user),
            AllowImageAssetAccessService.Instance,
            ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(
            CreateUpdateProductCommand(user.Id.Value, product.Id.Value) with { BaseAmount = 50 },
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains(nameof(UpdateProductCommand.BaseAmount), result.Error.Message, StringComparison.Ordinal);
        Assert.False(repository.UpdateCalled);
    }

    [Fact]
    public async Task UpdateProductCommandHandler_WithCurrentPieceUnitAndDefaultPortionAboveLimit_ReturnsValidationFailure() {
        var user = User.Create("update-product-piece-limit@example.com", "hash");
        var product = Product.Create(
            user.Id,
            name: "Vitamin",
            baseUnit: MeasurementUnit.Pcs,
            baseAmount: 1,
            defaultPortionAmount: 1,
            caloriesPerBase: 1,
            proteinsPerBase: 0,
            fatsPerBase: 0,
            carbsPerBase: 0,
            fiberPerBase: 0,
            alcoholPerBase: 0,
            visibility: Visibility.Private);
        var repository = new SingleProductRepository(product);
        var handler = new UpdateProductCommandHandler(
            repository,
            repository,
            new RecordingCleanupService(),
            new StubUserRepository(user),
            AllowImageAssetAccessService.Instance,
            ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(
            CreateUpdateProductCommand(user.Id.Value, product.Id.Value) with {
                DefaultPortionAmount = Product.MaxPieceDefaultPortionAmount + 1,
            },
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains(nameof(UpdateProductCommand.DefaultPortionAmount), result.Error.Message, StringComparison.Ordinal);
        Assert.False(repository.UpdateCalled);
    }

    [Fact]
    public async Task UpdateProductCommandHandler_WhenProductIsMissing_ReturnsNotAccessible() {
        var user = User.Create("update-product-missing@example.com", "hash");
        var productId = ProductId.New();
        var handler = new UpdateProductCommandHandler(
            new NoopProductRepository(),
            new NoopProductRepository(),
            new RecordingCleanupService(),
            new StubUserRepository(user),
            AllowImageAssetAccessService.Instance,
            ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(
            CreateUpdateProductCommand(user.Id.Value, productId.Value, name: "Updated"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Product.NotAccessible", result.Error.Code);
    }

    [Fact]
    public async Task UpdateProductCommandHandler_RenamePreservesPreciseNutritionAndRejectsStaleEdits() {
        var user = User.Create("product-rename@example.test", "hash");
        var product = Product.Create(user.Id, "Original", MeasurementUnit.Ml, 100, 125.75,
            53.125, 3.234, 2.345, 4.567, 0, 0, unknownNutrients: ProductNutrient.Fiber);
        ProductModel original = product.ToModel(isOwnedByCurrentUser: true);
        var repository = new SingleProductRepository(product);
        var handler = new UpdateProductCommandHandler(repository, repository, new RecordingCleanupService(),
            new StubUserRepository(user), AllowImageAssetAccessService.Instance, ProductTransactionRunner);
        UpdateProductCommand rename = CreateUpdateProductCommand(user.Id.Value, product.Id.Value, name: "Renamed") with {
            ExpectedRevision = original.Revision,
        };

        ProductModel updated = ResultAssert.Success(await handler.Handle(rename, CancellationToken.None));

        Assert.Equal("Renamed", updated.Name);
        Assert.NotEqual(original.Revision, updated.Revision, StringComparer.Ordinal);
        Assert.Equal(original.MeasurementRevision, updated.MeasurementRevision);
        Assert.Equal(nameof(MeasurementUnit.Ml), updated.BaseUnit);
        Assert.Equal(100, updated.BaseAmount);
        Assert.Equal(125.75, updated.DefaultPortionAmount);
        Assert.Equal(53.125, updated.CaloriesPerBase);
        Assert.Equal(3.234, updated.ProteinsPerBase);
        Assert.Equal(2.345, updated.FatsPerBase);
        Assert.Equal(4.567, updated.CarbsPerBase);
        Assert.Equal(["fiberPerBase"], updated.UnknownNutrients);

        Result<ProductModel> stale = await handler.Handle(rename with { Name = "Stale", CaloriesPerBase = 50 }, CancellationToken.None);
        ResultAssert.Failure(stale);
        Assert.Equal("Product.RevisionConflict", stale.Error.Code);
        Assert.Equal("Renamed", product.Name);
        Assert.Equal(53.125, product.CaloriesPerBase);
        Assert.Equal(updated.Revision, product.ToModel(isOwnedByCurrentUser: true).Revision);
    }

    [Fact]
    public async Task UpdateProductCommandHandler_PartialNutritionDistinguishesKnownZeroFromUnknown() {
        var user = User.Create("product-partial@example.test", "hash");
        var product = Product.Create(user.Id, "Original", MeasurementUnit.G, 100, 75, 156.75, 0, 4.25, 23.75, 0, 0,
            unknownNutrients: ProductNutrient.Proteins | ProductNutrient.Fiber);
        var repository = new SingleProductRepository(product);
        var handler = new UpdateProductCommandHandler(repository, repository, new RecordingCleanupService(),
            new StubUserRepository(user), AllowImageAssetAccessService.Instance, ProductTransactionRunner);
        UpdateProductCommand edit = CreateUpdateProductCommand(user.Id.Value, product.Id.Value);

        ProductModel knownZero = ResultAssert.Success(await handler.Handle(edit with {
            ExpectedRevision = product.ToModel(isOwnedByCurrentUser: true).Revision,
            ProteinsPerBase = 0,
        }, CancellationToken.None));
        Assert.Equal(["fiberPerBase"], knownZero.UnknownNutrients);
        Assert.Equal(0, knownZero.ProteinsPerBase);
        Assert.Equal(4.25, knownZero.FatsPerBase);

        ProductModel cleared = ResultAssert.Success(await handler.Handle(edit with {
            ExpectedRevision = knownZero.Revision,
            UnknownNutrients = ["fatsPerBase", "fiberPerBase"],
        }, CancellationToken.None));
        Assert.Equal(ProductNutrient.Fats | ProductNutrient.Fiber, product.UnknownNutrients);
        Assert.Equal(0, cleared.FatsPerBase);
        Assert.Equal(156.75, cleared.CaloriesPerBase);
        Assert.Equal(23.75, cleared.CarbsPerBase);
        Assert.Equal(knownZero.MeasurementRevision + 1, cleared.MeasurementRevision);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task UpdateProductCommandHandler_WhenProductIsUsed_AllowsOnlyVisibilityUpdate(bool visibilityOnly) {
        var user = User.Create("update-product-used@example.com", "hash");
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
        SetProductUsageCollections(product, mealItemsCount: 2, recipeIngredientsCount: 1);
        string? originalRevision = product.ToModel(isOwnedByCurrentUser: true).Revision;
        var repository = new SingleProductRepository(product);
        var cleanup = new RecordingCleanupService();
        var handler = new UpdateProductCommandHandler(
            repository,
            repository,
            cleanup,
            new StubUserRepository(user),
            AllowImageAssetAccessService.Instance,
            ProductTransactionRunner);

        UpdateProductCommand command = CreateUpdateProductCommand(user.Id.Value, product.Id.Value,
            name: visibilityOnly ? null : "Updated") with {
            Visibility = nameof(Visibility.Public),
            ExpectedRevision = originalRevision,
        };
        Result<ProductModel> result = await handler.Handle(command, CancellationToken.None);

        if (visibilityOnly) {
            ResultAssert.Success(result);
            Assert.Equal(Visibility.Public, product.Visibility);
            Assert.Equal(3, result.Value.UsageCount);
            Assert.NotEqual(originalRevision, result.Value.Revision, StringComparer.Ordinal);
            Assert.Equal(product.ToModel(isOwnedByCurrentUser: true).Revision, result.Value.Revision);
            Assert.True(repository.UpdateCalled);
            Assert.Equal("Apple", product.Name);
            Assert.Equal(52, product.CaloriesPerBase);
        } else {
            ResultAssert.Failure(result);
            Assert.Equal("Validation.Invalid", result.Error.Code);
            Assert.False(repository.UpdateCalled);
            Assert.Equal(Visibility.Private, product.Visibility);
        }
        Assert.Empty(cleanup.RequestedAssetIds);
    }

    [Fact]
    public async Task UpdateProductCommandHandler_WhenImageAssetAccessFails_ReturnsFailure() {
        var user = User.Create("update-product-forbidden-image@example.com", "hash");
        RecordingImageAssetAccessService access = new RecordingImageAssetAccessService()
            .WithFailure(ImageErrors.Forbidden());
        var handler = new UpdateProductCommandHandler(
            new NoopProductRepository(),
            new NoopProductRepository(),
            new RecordingCleanupService(),
            new StubUserRepository(user),
            access,
            ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(
            CreateUpdateProductCommand(user.Id.Value, ProductId.New().Value, imageAssetId: Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Image.Forbidden", result.Error.Code);
    }

    [Fact]
    public async Task UpdateProductCommandHandler_WithoutChanges_DoesNotPersistOrCleanup() {
        var user = User.Create("update-product@example.com", "hash");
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

        var repository = new SingleProductRepository(product);
        var cleanup = new RecordingCleanupService();
        var handler = new UpdateProductCommandHandler(repository, repository, cleanup, new StubUserRepository(user), AllowImageAssetAccessService.Instance, ProductTransactionRunner);

        Result<ProductModel> result = await handler.Handle(
            new UpdateProductCommand(
                user.Id.Value,
                product.Id.Value,
                Barcode: null,
                ClearBarcode: false,
                Name: null,
                Brand: null,
                ClearBrand: false,
                ProductType: null,
                Category: null,
                ClearCategory: false,
                Description: null,
                ClearDescription: false,
                Comment: null,
                ClearComment: false,
                ImageUrl: null,
                ClearImageUrl: false,
                ImageAssetId: null,
                ClearImageAssetId: false,
                BaseUnit: null,
                BaseAmount: null,
                DefaultPortionAmount: null,
                CaloriesPerBase: null,
                ProteinsPerBase: null,
                FatsPerBase: null,
                CarbsPerBase: null,
                FiberPerBase: null,
                AlcoholPerBase: null,
                Visibility: null),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(repository.GetByIdForUpdateCalled);
        Assert.False(repository.UpdateCalled);
        Assert.Empty(cleanup.RequestedAssetIds);
    }

}
