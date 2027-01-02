using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Domain.Primitives;
using FoodDiary.Results;
using FoodDiary.Modules.Products.Application.Queries.GetProductById;
using FoodDiary.Modules.Products.Application.Queries.GetProducts;
using FoodDiary.Modules.Products.Application.Queries.GetProductsOverview;
using FoodDiary.Modules.Products.Application.Queries.GetRecentProducts;
using FoodDiary.Modules.RecentItems.Contracts.Common;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Application.Models;
using FluentValidation.Results;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Mediator;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Queries.ReadFavoriteProductIds;

namespace FoodDiary.Modules.Products.Application.Tests;

public partial class ProductsFeatureTests {

    private static ISender CreateProductFavoritesSender() {
        ISender sender = Substitute.For<ISender>();
        sender.Send(Arg.Any<ReadFavoriteProductIdsQuery>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<ProductId, (Guid, DateTime, double?)>());
        return sender;
    }

    [Fact]
    public async Task GetProductsQueryHandler_PreservesFavoriteStateForTheAuthenticatedProductPage() {
        var user = User.Create("favorite-product-page@example.com", "hash");
        Product favoriteProduct = CreateProduct(user.Id, "Favorite oats");
        Product ordinaryProduct = CreateProduct(user.Id, "Ordinary oats");
        var favoriteId = Guid.NewGuid();
        ISender sender = CreateProductFavoritesSender();
        sender.Send(Arg.Any<ReadFavoriteProductIdsQuery>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<ProductId, (Guid, DateTime, double?)> { [favoriteProduct.Id] = (favoriteId, favoriteProduct.CreatedOnUtc, 42) });
        var snapshots = new TestReadSnapshot();
        var handler = new GetProductsQueryHandler(
            new OverviewProductReadService([(favoriteProduct, 0), (ordinaryProduct, 0)]),
            new StubUserRepository(user), sender, snapshots, TimeProvider.System);
        using var cancellation = new CancellationTokenSource();

        PagedResponse<ProductModel> response = ResultAssert.Success(await handler.Handle(
            new GetProductsQuery(user.Id.Value, 1, 10, Search: "oats", IncludePublic: true), cancellation.Token));

        Assert.Equal(1, snapshots.Calls);
        Assert.Equal(cancellation.Token, snapshots.OuterToken);
        ProductModel favoriteItem = Assert.Single(response.Data, item => item.Id == favoriteProduct.Id.Value);
        ProductModel ordinaryItem = Assert.Single(response.Data, item => item.Id == ordinaryProduct.Id.Value);
        Assert.Multiple(
            () => Assert.True(favoriteItem.IsFavorite),
            () => Assert.Equal(favoriteId, favoriteItem.FavoriteProductId),
            () => Assert.Equal(42, favoriteItem.PreferredPortionAmount),
            () => Assert.Null(ordinaryItem.PreferredPortionAmount),
            () => Assert.False(ordinaryItem.IsFavorite),
            () => Assert.Null(ordinaryItem.FavoriteProductId));
        await sender.Received(1).Send(Arg.Is<ReadFavoriteProductIdsQuery>(query =>
            query.UserId == user.Id && query.ProductIds.Count == 2 &&
            query.ProductIds.Contains(favoriteProduct.Id) && query.ProductIds.Contains(ordinaryProduct.Id)), snapshots.ReadToken);
    }

    [Fact]
    public async Task GetProductsOverviewQueryValidator_WithEmptyUserId_Fails() {
        var validator = new GetProductsOverviewQueryValidator();
        var query = new GetProductsOverviewQuery(Guid.Empty, 1, 10, Search: null, IncludePublic: true);

        ValidationResult result = await validator.ValidateAsync(query);

        Assert.False(result.IsValid);
    }

    [Fact]
    public async Task GetRecentProductsQueryValidator_WithValidUserId_Passes() {
        var validator = new GetRecentProductsQueryValidator();
        var query = new GetRecentProductsQuery(Guid.NewGuid(), 10, IncludePublic: true);

        ValidationResult result = await validator.ValidateAsync(query);

        Assert.True(result.IsValid);
    }

    [Fact]
    public async Task GetProductsQueryHandler_WithMissingUserId_ReturnsInvalidToken() {
        var handler = new GetProductsQueryHandler(new OverviewProductReadService(), new StubUserRepository(User.Create("user@example.com", "hash")), CreateProductFavoritesSender(), new TestReadSnapshot(), TimeProvider.System);
        var query = new GetProductsQuery(UserId: null, 1, 10, Search: null, IncludePublic: true);

        Result<PagedResponse<ProductModel>> result = await handler.Handle(query, CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetProductsQueryHandler_ReturnsPagedProductsAndAppliesProductTypeFilter() {
        var user = User.Create("products-page@example.com", "hash");
        var owned = Product.Create(
            user.Id,
            name: "Owned Apple",
            baseUnit: MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 120,
            caloriesPerBase: 52,
            proteinsPerBase: 0.3,
            fatsPerBase: 0.2,
            carbsPerBase: 14,
            fiberPerBase: 2.4,
            alcoholPerBase: 0,
            productType: ProductType.Fruit,
            visibility: Visibility.Private);
        var supplement = Product.Create(
            user.Id,
            name: "Protein",
            baseUnit: MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 30,
            caloriesPerBase: 120,
            proteinsPerBase: 24,
            fatsPerBase: 2,
            carbsPerBase: 4,
            fiberPerBase: 0,
            alcoholPerBase: 0,
            productType: ProductType.Dairy,
            visibility: Visibility.Private);
        var repository = new OverviewProductReadService([(owned, 4), (supplement, 2)]);
        var handler = new GetProductsQueryHandler(repository, new StubUserRepository(user), CreateProductFavoritesSender(), new TestReadSnapshot(), TimeProvider.System);

        Result<PagedResponse<ProductModel>> result = await handler.Handle(
            new GetProductsQuery(user.Id.Value, Page: 0, Limit: 0, Search: "ignored", IncludePublic: true, ProductTypes: ["fruit", "Fruit", "invalid"]),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(1, result.Value.Page);
        Assert.Equal(1, result.Value.Limit);
        ProductModel item = Assert.Single(result.Value.Data);
        Assert.Equal(owned.Id.Value, item.Id);
        Assert.Equal(4, item.UsageCount);
        Assert.True(item.IsOwnedByCurrentUser);
    }

    [Fact]
    public async Task GetProductsQueryHandler_WithExtremePaging_ClampsBeforeCreatingResponse() {
        var user = User.Create("products-extreme-page@example.com", "hash");
        var handler = new GetProductsQueryHandler(new OverviewProductReadService(), new StubUserRepository(user), CreateProductFavoritesSender(), new TestReadSnapshot(), TimeProvider.System);

        Result<PagedResponse<ProductModel>> result = await handler.Handle(
            new GetProductsQuery(user.Id.Value, int.MaxValue, int.MaxValue, Search: null, IncludePublic: true),
            CancellationToken.None);

        PagedResponse<ProductModel> response = ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(10_000, response.Page),
            () => Assert.Equal(100, response.Limit));
    }

    [Fact]
    public async Task GetProductByIdQueryHandler_WithEmptyProductId_ReturnsValidationFailure() {
        var handler = new GetProductByIdQueryHandler(new OverviewProductReadService(), new StubUserRepository(User.Create("user@example.com", "hash")), CreateProductFavoritesSender(), new TestReadSnapshot(), TimeProvider.System);

        Result<ProductModel> result = await handler.Handle(
            new GetProductByIdQuery(Guid.NewGuid(), Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("ProductId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task GetProductByIdQueryHandler_WithMissingUserId_ReturnsInvalidToken() {
        var handler = new GetProductByIdQueryHandler(
            new OverviewProductReadService(),
            new StubUserRepository(User.Create("product-by-id-invalid-token@example.com", "hash")), CreateProductFavoritesSender(), new TestReadSnapshot(), TimeProvider.System);

        Result<ProductModel> result = await handler.Handle(
            new GetProductByIdQuery(UserId: null, ProductId.New().Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetProductByIdQueryHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("product-by-id-deleted-user@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var handler = new GetProductByIdQueryHandler(
            new OverviewProductReadService(),
            new StubUserRepository(user), CreateProductFavoritesSender(), new TestReadSnapshot(), TimeProvider.System);

        Result<ProductModel> result = await handler.Handle(
            new GetProductByIdQuery(user.Id.Value, ProductId.New().Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task GetProductsQueryHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("deleted-product@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var handler = new GetProductsQueryHandler(new OverviewProductReadService(), new StubUserRepository(user), CreateProductFavoritesSender(), new TestReadSnapshot(), TimeProvider.System);

        Result<PagedResponse<ProductModel>> result = await handler.Handle(
            new GetProductsQuery(user.Id.Value, 1, 10, Search: null, IncludePublic: true),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task GetProductByIdQueryHandler_WithAccessibleProduct_ReturnsUsageAndOwnerComment() {
        var user = User.Create("product-by-id@example.com", "hash");
        var product = Product.Create(
            user.Id,
            name: "Chicken",
            baseUnit: MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 100,
            caloriesPerBase: 165,
            proteinsPerBase: 31,
            fatsPerBase: 3.6,
            carbsPerBase: 0,
            fiberPerBase: 0,
            alcoholPerBase: 0,
            comment: "Private note",
            visibility: Visibility.Private);

        SetProductUsageCollections(product, mealItemsCount: 2, recipeIngredientsCount: 1);
        var handler = new GetProductByIdQueryHandler(
            new OverviewProductReadService(productsByIdWithUsage: new Dictionary<ProductId, (Product Product, int UsageCount)> {
                [product.Id] = (product, 3),
            }),
            new StubUserRepository(user), CreateProductFavoritesSender(), new TestReadSnapshot(), TimeProvider.System);

        Result<ProductModel> result = await handler.Handle(new GetProductByIdQuery(user.Id.Value, product.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(product.Id.Value, result.Value.Id);
        Assert.Equal(3, result.Value.UsageCount);
        Assert.True(result.Value.IsOwnedByCurrentUser);
        Assert.Equal("Private note", result.Value.Comment);
    }

    [Fact]
    public async Task GetProductByIdQueryHandler_WithAnotherUsersPublicProduct_ReturnsDetailWithoutComment() {
        var owner = User.Create("public-product-owner@example.com", "hash");
        var currentUser = User.Create("public-product-reader@example.com", "hash");
        var product = Product.Create(
            owner.Id,
            name: "Public chicken",
            baseUnit: MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 100,
            caloriesPerBase: 165,
            proteinsPerBase: 31,
            fatsPerBase: 3.6,
            carbsPerBase: 0,
            fiberPerBase: 0,
            alcoholPerBase: 0,
            comment: "Owner-only note",
            visibility: Visibility.Public);
        var handler = new GetProductByIdQueryHandler(
            new OverviewProductReadService(productsByIdWithUsage: new Dictionary<ProductId, (Product Product, int UsageCount)> {
                [product.Id] = (product, 0),
            }),
            new StubUserRepository(currentUser), CreateProductFavoritesSender(), new TestReadSnapshot(), TimeProvider.System);

        Result<ProductModel> result = await handler.Handle(
            new GetProductByIdQuery(currentUser.Id.Value, product.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.False(result.Value.IsOwnedByCurrentUser);
        Assert.Null(result.Value.Comment);
    }

    [Fact]
    public async Task GetRecentProductsQueryHandler_WithMissingUserId_ReturnsInvalidToken() {
        GetRecentProductsQueryHandler handler = CreateRecentProductsHandler(new StubRecentItemRepository([]), new OverviewProductReadService());

        Result<IReadOnlyList<ProductModel>> result = await handler.Handle(new GetRecentProductsQuery(UserId: null, 10, IncludePublic: true), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetRecentProductsQueryHandler_WhenNoRecentProducts_ReturnsEmptyList() {
        var userId = UserId.New();
        var recentRepository = new StubRecentItemRepository([]);
        GetRecentProductsQueryHandler handler = CreateRecentProductsHandler(recentRepository, new OverviewProductReadService());

        Result<IReadOnlyList<ProductModel>> result = await handler.Handle(new GetRecentProductsQuery(userId.Value, 10, IncludePublic: true), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(result.Value);
        Assert.Equal(1, recentRepository.GetRecentProductsCallCount);
    }

    [Fact]
    public async Task GetRecentProductsQueryHandler_ReturnsProductsInRecentOrderAndSkipsMissingItems() {
        var userId = UserId.New();
        var owned = Product.Create(
            userId,
            name: "Owned Apple",
            baseUnit: MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 120,
            caloriesPerBase: 52,
            proteinsPerBase: 0.3,
            fatsPerBase: 0.2,
            carbsPerBase: 14,
            fiberPerBase: 2.4,
            alcoholPerBase: 0,
            visibility: Visibility.Private);
        var publicProduct = Product.Create(
            UserId.New(),
            name: "Public Yogurt",
            baseUnit: MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 150,
            caloriesPerBase: 73,
            proteinsPerBase: 9.5,
            fatsPerBase: 2.1,
            carbsPerBase: 3.8,
            fiberPerBase: 0,
            alcoholPerBase: 0,
            visibility: Visibility.Public);
        var missingProductId = ProductId.New();
        var readService = new OverviewProductReadService(
            productsByIdWithUsage: new Dictionary<ProductId, (Product Product, int UsageCount)> {
                [owned.Id] = (owned, 7),
                [publicProduct.Id] = (publicProduct, 3),
            });
        var recentRepository = new StubRecentItemRepository([
            new RecentProductUsage(publicProduct.Id, 3, DateTime.UtcNow),
            new RecentProductUsage(missingProductId, 9, DateTime.UtcNow),
            new RecentProductUsage(owned.Id, 7, DateTime.UtcNow),
        ]);
        GetRecentProductsQueryHandler handler = CreateRecentProductsHandler(recentRepository, readService);

        Result<IReadOnlyList<ProductModel>> result = await handler.Handle(new GetRecentProductsQuery(userId.Value, 99, IncludePublic: true), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(2, result.Value.Count);
        Assert.Equal([publicProduct.Id.Value, owned.Id.Value], [.. result.Value.Select(x => x.Id)]);
        Assert.False(result.Value[0].IsOwnedByCurrentUser);
        Assert.True(result.Value[1].IsOwnedByCurrentUser);
        Assert.Equal(3, result.Value[0].UsageCount);
        Assert.Equal(7, result.Value[1].UsageCount);
    }

}
