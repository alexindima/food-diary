using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Usda.Application.Commands.LinkProductToUsdaFood;
using FoodDiary.Modules.Usda.Application.Commands.UnlinkProductFromUsdaFood;
using FoodDiary.Modules.Usda.Application.Abstractions.Common;
using FoodDiary.Modules.Usda.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Usda.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Usda.Application.Tests;

[ExcludeFromCodeCoverage]
public class UsdaFeatureTests {
    [Fact]
    public async Task LinkProductToUsdaFood_WithValidData_Succeeds() {
        var userId = UserId.New();
        var product = Product.Create(userId, "Chicken", MeasurementUnit.G, 100, defaultPortionAmount: null, 165, 31, 3.6, 0, 0, 0);
        var usdaFood = new UsdaFood { FdcId = 171077, Description = "Chicken, breast" };
        IUsdaProductLinkService productLinkService = CreateProductLinkService(product);
        IUsdaFoodRepository usdaRepo = CreateUsdaFoodRepository(usdaFood);

        var handler = new LinkProductToUsdaFoodCommandHandler(productLinkService, usdaRepo, Substitute.For<ICurrentUserAccessService>(), Substitute.For<IUsdaFoodSearchService>());
        Result result = await handler.Handle(
            new LinkProductToUsdaFoodCommand(userId.Value, product.Id.Value, 171077, "seen"),
            CancellationToken.None);

        ResultAssert.Success(result);
        await productLinkService.Received(1).GetLinkedFoodAsync(
            product.Id,
            userId,
            Arg.Any<CancellationToken>());
        await productLinkService.Received(1).LinkAsync(product.Id, userId, 171077, "seen", Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task LinkProductToUsdaFood_WhenProductNotFound_ReturnsFailure() {
        var handler = new LinkProductToUsdaFoodCommandHandler(
            CreateProductLinkService(product: null), CreateUsdaFoodRepository(food: null), Substitute.For<ICurrentUserAccessService>(), Substitute.For<IUsdaFoodSearchService>());

        Result result = await handler.Handle(
            new LinkProductToUsdaFoodCommand(Guid.NewGuid(), Guid.NewGuid(), 171077, "seen"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NotAccessible", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task LinkProductToUsdaFood_WhenUsdaFoodNotFound_ReturnsFailure() {
        var userId = UserId.New();
        var product = Product.Create(userId, "Chicken", MeasurementUnit.G, 100, defaultPortionAmount: null, 165, 31, 3.6, 0, 0, 0);
        var handler = new LinkProductToUsdaFoodCommandHandler(
            CreateProductLinkService(product), CreateUsdaFoodRepository(food: null), Substitute.For<ICurrentUserAccessService>(), Substitute.For<IUsdaFoodSearchService>());

        Result result = await handler.Handle(
            new LinkProductToUsdaFoodCommand(userId.Value, product.Id.Value, 999999, "seen"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("FoodNotFound", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task LinkProductToUsdaFood_WhenLinkIsRejected_ReturnsNotAccessible() {
        var userId = UserId.New();
        var product = Product.Create(userId, "Chicken", MeasurementUnit.G, 100, defaultPortionAmount: null, 165, 31, 3.6, 0, 0, 0);
        var usdaFood = new UsdaFood { FdcId = 171077, Description = "Chicken, breast" };
        IUsdaProductLinkService productLinkService = CreateProductLinkService(product);
        productLinkService
            .LinkAsync(
                productId: product.Id,
                userId: userId,
                fdcId: usdaFood.FdcId,
                expectedRevision: "seen",
                cancellationToken: Arg.Any<CancellationToken>())
            .Returns(Result.Failure(new Error("Product.NotAccessible", "Product is inaccessible", Kind: ErrorKind.NotFound)));
        var handler = new LinkProductToUsdaFoodCommandHandler(
            productLinkService,
            CreateUsdaFoodRepository(usdaFood),
            Substitute.For<ICurrentUserAccessService>(), Substitute.For<IUsdaFoodSearchService>());

        Result result = await handler.Handle(
            new LinkProductToUsdaFoodCommand(userId.Value, product.Id.Value, usdaFood.FdcId, "seen"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NotAccessible", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task UnlinkProductFromUsdaFood_WithValidData_Succeeds() {
        var userId = UserId.New();
        var product = Product.Create(userId, "Chicken", MeasurementUnit.G, 100, defaultPortionAmount: null, 165, 31, 3.6, 0, 0, 0);
        IUsdaProductLinkService productLinkService = CreateProductLinkService(product);

        var handler = new UnlinkProductFromUsdaFoodCommandHandler(productLinkService, Substitute.For<ICurrentUserAccessService>());
        Result result = await handler.Handle(
            new UnlinkProductFromUsdaFoodCommand(userId.Value, product.Id.Value, "revision"),
            CancellationToken.None);

        ResultAssert.Success(result);
        await productLinkService.Received(1).UnlinkAsync(product.Id, userId, "revision", Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task UnlinkProductFromUsdaFood_WhenProductNotFound_ReturnsFailure() {
        var handler = new UnlinkProductFromUsdaFoodCommandHandler(CreateProductLinkService(product: null), Substitute.For<ICurrentUserAccessService>());

        Result result = await handler.Handle(
            new UnlinkProductFromUsdaFoodCommand(Guid.NewGuid(), Guid.NewGuid(), "revision"),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task LinkProductToUsdaFood_WithNullUserId_ReturnsFailure() {
        var handler = new LinkProductToUsdaFoodCommandHandler(
            CreateProductLinkService(product: null), CreateUsdaFoodRepository(food: null), Substitute.For<ICurrentUserAccessService>(), Substitute.For<IUsdaFoodSearchService>());

        Result result = await handler.Handle(
            new LinkProductToUsdaFoodCommand(UserId: null, Guid.NewGuid(), 1, "seen"), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task UnlinkProductFromUsdaFood_WithNullUserId_ReturnsFailure() {
        var handler = new UnlinkProductFromUsdaFoodCommandHandler(CreateProductLinkService(product: null), Substitute.For<ICurrentUserAccessService>());

        Result result = await handler.Handle(
            new UnlinkProductFromUsdaFoodCommand(UserId: null, Guid.NewGuid(), "revision"), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    private static IUsdaProductLinkService CreateProductLinkService(Product? product) {
        IUsdaProductLinkService service = Substitute.For<IUsdaProductLinkService>();
        service
            .GetLinkedFoodAsync(Arg.Any<ProductId>(), Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(product is not null ? Result.Success<int?>(value: null) : Result.Failure<int?>(new Error("Product.NotAccessible", "Product is inaccessible", Kind: ErrorKind.NotFound)));
        service
            .LinkAsync(Arg.Any<ProductId>(), Arg.Any<UserId>(), Arg.Any<int>(), "seen", Arg.Any<CancellationToken>())
            .Returns(product is not null ? Result.Success() : Result.Failure(new Error("Product.NotAccessible", "Product is inaccessible", Kind: ErrorKind.NotFound)));
        service
            .UnlinkAsync(Arg.Any<ProductId>(), Arg.Any<UserId>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(product is not null ? Result.Success() : Result.Failure(new Error("Product.NotAccessible", "Product is inaccessible", Kind: ErrorKind.NotFound)));
        return service;
    }

    private static IUsdaFoodRepository CreateUsdaFoodRepository(UsdaFood? food) {
        IUsdaFoodRepository repository = Substitute.For<IUsdaFoodRepository>();
        repository
            .GetByFdcIdAsync(Arg.Any<int>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(food));
        return repository;
    }
}
