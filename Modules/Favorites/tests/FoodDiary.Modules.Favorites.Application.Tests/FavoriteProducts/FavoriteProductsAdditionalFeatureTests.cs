using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Mediator;
using FoodDiary.Testing;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Queries.ReadFavoriteProducts;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Queries.ReadProductFavoriteStatus;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Queries.ReadProductFavoriteStatus;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Results;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteProducts.Common;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Common;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteProducts.Models;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Models;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Commands.AddFavoriteProduct;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Commands.RemoveFavoriteProduct;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Commands.UpdateFavoriteProduct;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Queries.GetFavoriteProducts;
using FoodDiary.Modules.Favorites.Application.FavoriteProducts.Queries.IsProductFavorite;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteProducts;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Favorites.Application.Tests.FavoriteProducts;

[ExcludeFromCodeCoverage]
public sealed class FavoriteProductsAdditionalFeatureTests {
    [Fact]
    public async Task UpdateFavoriteProduct_PortionOnlyPreservesNameAndChecksMeasurementBeforeMutation() {
        var user = User.Create("portion-only@example.test", "hash");
        Product product = CreateProduct(user.Id, "Orange");
        var favorite = FavoriteProduct.Create(user.Id, product.Id, "My snack", 125);
        var repository = new InMemoryFavoriteProductRepository(product, [favorite]);
        IFavoriteProductSourceReadService source = Substitute.For<IFavoriteProductSourceReadService>();
        source.GetAccessibleAsync(product.Id, user.Id, 1, Arg.Any<CancellationToken>())
            .Returns(Result.Failure<FavoriteProductSourceModel>(ProductErrors.MeasurementConflict));
        source.GetAccessibleAsync(product.Id, user.Id, 2, Arg.Any<CancellationToken>())
            .Returns(Result.Success(TestProductOverview.From(product, user.Id) with { MeasurementRevision = 2 }));
        var handler = new UpdateFavoriteProductCommandHandler(repository, CreateCurrentUserAccessService(user), source);
        var command = new UpdateFavoriteProductCommand(user.Id.Value, favorite.Id.Value, Name: null, PreferredPortionAmount: 150, ExpectedMeasurementRevision: 1, PreserveName: true);

        ResultAssert.Failure(await handler.Handle(command, CancellationToken.None), "Product.MeasurementConflict");
        Assert.Equal(125, favorite.PreferredPortionAmount);
        FavoriteProductModel updated = ResultAssert.Success(await handler.Handle(
            command with { ExpectedMeasurementRevision = 2 }, CancellationToken.None));
        Assert.Multiple(
            () => Assert.Equal("My snack", updated.Name),
            () => Assert.Equal(2, favorite.PreferredMeasurementRevision),
            () => Assert.Equal(150, updated.PreferredPortionAmount));
    }

    [Theory]
    [InlineData(null, 0, true)]
    [InlineData(0d, 0, false)]
    [InlineData(double.NaN, 0, false)]
    [InlineData(1_000_000d, 0, true)]
    [InlineData(1_000_001d, 0, false)]
    [InlineData(10d, -1, false)]
    public async Task FavoritePortions_ValidateQuantityAndRevision(double? amount, int revision, bool valid) {
        var add = new AddFavoriteProductCommand(Guid.NewGuid(), Guid.NewGuid(), Name: null, amount, revision);
        var update = new UpdateFavoriteProductCommand(Guid.NewGuid(), Guid.NewGuid(), Name: null, amount, revision);
        Assert.Equal(valid, (await new AddFavoriteProductCommandValidator().ValidateAsync(add)).IsValid);
        Assert.Equal(valid, (await new UpdateFavoriteProductCommandValidator().ValidateAsync(update)).IsValid);
    }

    [Fact]
    public async Task UpdateFavoriteProduct_WhenSourceAccessIsLost_DoesNotMutateFavorite() {
        var user = User.Create("favorite@example.com", "hash");
        var favorite = FavoriteProduct.Create(user.Id, ProductId.New(), "Original", 125);
        IFavoriteProductWriteRepository repository = Substitute.For<IFavoriteProductWriteRepository>();
        repository.GetByIdAsync(favorite.Id, user.Id, asTracking: true, Arg.Any<CancellationToken>()).Returns(favorite);
        IFavoriteProductSourceReadService source = Substitute.For<IFavoriteProductSourceReadService>();
        source.GetAccessibleAsync(favorite.ProductId, user.Id, expectedMeasurementRevision: null, Arg.Any<CancellationToken>())
            .Returns(Result.Failure<FavoriteProductSourceModel>(new Error("Product.Forbidden", "Denied", ErrorKind.Forbidden)));

        Result<FavoriteProductModel> result = await new UpdateFavoriteProductCommandHandler(repository, CreateCurrentUserAccessService(user), source)
            .Handle(new UpdateFavoriteProductCommand(user.Id.Value, favorite.Id.Value, "Changed", 300), CancellationToken.None);

        ResultAssert.Failure(result, "FavoriteProduct.NotFound");
        Assert.Equal("Original", favorite.Name);
        Assert.Equal(125, favorite.PreferredPortionAmount);
        await repository.DidNotReceiveWithAnyArgs().UpdateAsync(default!, default);
    }
    [Fact]
    public async Task StarAndReset_KeepProductWithoutPinningItsCurrentDefaultAsync() {
        var user = User.Create("star-only@example.com", "hash");
        Product product = CreateProduct(user.Id, "Pear");
        var repository = new InMemoryFavoriteProductRepository(product);
        ICurrentUserAccessService access = CreateCurrentUserAccessService(user);
        var add = new AddFavoriteProductCommandHandler(repository, repository, access);
        var update = new UpdateFavoriteProductCommandHandler(repository, access, repository);
        FavoriteProductModel star = ResultAssert.Success(await add.Handle(
            new AddFavoriteProductCommand(user.Id.Value, product.Id.Value, "Snack", PreferredPortionAmount: null), CancellationToken.None));
        FavoriteProduct stored = Assert.IsType<FavoriteProduct>(repository.AddedFavorite);
        Assert.Multiple(
            () => Assert.Null(stored.PreferredMeasurementRevision),
            () => Assert.Null(stored.PreferredPortionAmount),
            () => Assert.Equal(100, star.PreferredPortionAmount),
            () => Assert.False(star.HasPreferredPortion));

        var set = new UpdateFavoriteProductCommand(user.Id.Value, star.Id, Name: null, 100, PreserveName: true);
        FavoriteProductModel preferred = ResultAssert.Success(await update.Handle(set, CancellationToken.None));
        Assert.Multiple(
            () => Assert.True(preferred.HasPreferredPortion),
            () => Assert.Equal(100, stored.PreferredPortionAmount),
            () => Assert.Equal(preferred.MeasurementRevision, stored.PreferredMeasurementRevision));

        FavoriteProductModel reset = ResultAssert.Success(await update.Handle(set with { PreferredPortionAmount = null }, CancellationToken.None));
        Assert.Multiple(
            () => Assert.Equal(star.Id, reset.Id),
            () => Assert.Equal("Snack", reset.Name),
            () => Assert.False(reset.HasPreferredPortion),
            () => Assert.Equal(100, reset.PreferredPortionAmount),
            () => Assert.Null(stored.PreferredMeasurementRevision),
            () => Assert.Null(stored.PreferredPortionAmount),
            () => Assert.False(repository.DeleteCalled));
    }

    [Fact]
    public async Task AddFavoriteProduct_WithAccessibleProduct_PersistsAndReturnsModel() {
        var user = User.Create("favorite-product@example.com", "hash");
        Product product = CreateProduct(user.Id, "Greek Yogurt");
        var favoriteRepository = new InMemoryFavoriteProductRepository(product);
        var handler = new AddFavoriteProductCommandHandler(
            favoriteRepository,
            new SingleProductRepository(product),
            CreateCurrentUserAccessService(user));

        Result<FavoriteProductModel> result = await handler.Handle(
            new AddFavoriteProductCommand(user.Id.Value, product.Id.Value, "Breakfast", 125),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(favoriteRepository.AddedFavorite);
        Assert.Equal(product.Id.Value, result.Value.ProductId);
        Assert.Equal("Greek Yogurt", result.Value.ProductName);
        Assert.Equal("Breakfast", result.Value.Name);
        Assert.Equal(125, result.Value.PreferredPortionAmount);
    }

    [Fact]
    public async Task AddFavoriteProduct_WhenProductMissing_ReturnsNotFound() {
        var user = User.Create("missing-favorite-product@example.com", "hash");
        var handler = new AddFavoriteProductCommandHandler(
            new InMemoryFavoriteProductRepository(),
            new SingleProductRepository(product: null),
            CreateCurrentUserAccessService(user));

        Result<FavoriteProductModel> result = await handler.Handle(
            new AddFavoriteProductCommand(user.Id.Value, Guid.NewGuid(), "Missing", PreferredPortionAmount: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Product.NotFound", result.Error.Code);
    }

    [Fact]
    public async Task AddFavoriteProduct_WhenAlreadyExists_ReturnsFailure() {
        var user = User.Create("duplicate-favorite-product@example.com", "hash");
        Product product = CreateProduct(user.Id, "Apple");
        var existing = FavoriteProduct.Create(user.Id, product.Id, "Existing");
        var handler = new AddFavoriteProductCommandHandler(
            new InMemoryFavoriteProductRepository(product, [existing]),
            new SingleProductRepository(product),
            CreateCurrentUserAccessService(user));

        Result<FavoriteProductModel> result = await handler.Handle(
            new AddFavoriteProductCommand(user.Id.Value, product.Id.Value, "Again", PreferredPortionAmount: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("FavoriteProduct.AlreadyExists", result.Error.Code);
    }

    [Fact]
    public async Task AddFavoriteProduct_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new AddFavoriteProductCommandHandler(
            new InMemoryFavoriteProductRepository(),
            new SingleProductRepository(product: null),
            CreateCurrentUserAccessService(User.Create("invalid-add-favorite-product@example.com", "hash")));

        Result<FavoriteProductModel> result = await handler.Handle(
            new AddFavoriteProductCommand(Guid.Empty, Guid.NewGuid(), "Invalid", PreferredPortionAmount: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task AddFavoriteProduct_WhenUserMissing_ReturnsInvalidToken() {
        Product product = CreateProduct(UserId.New(), "Missing User Apple");
        var handler = new AddFavoriteProductCommandHandler(
            new InMemoryFavoriteProductRepository(product),
            new SingleProductRepository(product),
            CreateCurrentUserAccessService(user: null));

        Result<FavoriteProductModel> result = await handler.Handle(
            new AddFavoriteProductCommand(Guid.NewGuid(), product.Id.Value, "Snack", PreferredPortionAmount: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task AddFavoriteProduct_WithEmptyProductId_ReturnsValidationFailure() {
        var user = User.Create("empty-product-id@example.com", "hash");
        var handler = new AddFavoriteProductCommandHandler(
            new InMemoryFavoriteProductRepository(),
            new SingleProductRepository(product: null),
            CreateCurrentUserAccessService(user));

        Result<FavoriteProductModel> result = await handler.Handle(
            new AddFavoriteProductCommand(user.Id.Value, Guid.Empty, "Invalid", PreferredPortionAmount: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("ProductId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task GetFavoriteProducts_ReturnsMappedFavorites() {
        var user = User.Create("get-favorite-products@example.com", "hash");
        Product product = CreateProduct(user.Id, "Chicken");
        var favorite = FavoriteProduct.Create(user.Id, product.Id, "Lunch");
        var handler = new GetFavoriteProductsQueryHandler(RequestTestSender.Create(new ReadFavoriteProductsQueryHandler(
            new InMemoryFavoriteProductRepository(product, [favorite]))),
            CreateCurrentUserAccessService(user));

        Result<IReadOnlyList<FavoriteProductModel>> result = await handler.Handle(new GetFavoriteProductsQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Single(result.Value);
        Assert.Equal("Chicken", result.Value[0].ProductName);
        Assert.Equal(product.DefaultPortionAmount, result.Value[0].PreferredPortionAmount);
    }

    [Fact]
    public async Task GetFavoriteProducts_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new GetFavoriteProductsQueryHandler(RequestTestSender.Create(new ReadFavoriteProductsQueryHandler(
            new InMemoryFavoriteProductRepository())),
            CreateCurrentUserAccessService(User.Create("invalid-get-favorite-products@example.com", "hash")));

        Result<IReadOnlyList<FavoriteProductModel>> result = await handler.Handle(new GetFavoriteProductsQuery(Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetFavoriteProducts_WhenUserMissing_ReturnsInvalidToken() {
        var handler = new GetFavoriteProductsQueryHandler(RequestTestSender.Create(new ReadFavoriteProductsQueryHandler(
            new InMemoryFavoriteProductRepository())),
            CreateCurrentUserAccessService(user: null));

        Result<IReadOnlyList<FavoriteProductModel>> result = await handler.Handle(new GetFavoriteProductsQuery(Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetFavoriteProducts_WhenUserDeleted_ReturnsAccessFailure() {
        var user = User.Create("deleted-get-favorite-products@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var handler = new GetFavoriteProductsQueryHandler(RequestTestSender.Create(new ReadFavoriteProductsQueryHandler(
            new InMemoryFavoriteProductRepository())),
            CreateCurrentUserAccessService(user));

        Result<IReadOnlyList<FavoriteProductModel>> result = await handler.Handle(new GetFavoriteProductsQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task IsProductFavorite_ReturnsFalseWhenFavoriteMissing() {
        var user = User.Create("is-favorite-product@example.com", "hash");
        var handler = new IsProductFavoriteQueryHandler(RequestTestSender.Create(new ReadProductFavoriteStatusQueryHandler(
            new InMemoryFavoriteProductRepository())),
            CreateCurrentUserAccessService(user));

        Result<bool> result = await handler.Handle(
            new IsProductFavoriteQuery(user.Id.Value, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.False(result.Value);
    }

    [Fact]
    public async Task IsProductFavorite_WhenUserDeleted_ReturnsAccessFailure() {
        var user = User.Create("deleted-is-favorite-product@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var handler = new IsProductFavoriteQueryHandler(RequestTestSender.Create(new ReadProductFavoriteStatusQueryHandler(
            new InMemoryFavoriteProductRepository())),
            CreateCurrentUserAccessService(user));

        Result<bool> result = await handler.Handle(
            new IsProductFavoriteQuery(user.Id.Value, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task IsProductFavorite_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new IsProductFavoriteQueryHandler(RequestTestSender.Create(new ReadProductFavoriteStatusQueryHandler(
            new InMemoryFavoriteProductRepository())),
            CreateCurrentUserAccessService(User.Create("invalid-is-favorite-product@example.com", "hash")));

        Result<bool> result = await handler.Handle(
            new IsProductFavoriteQuery(Guid.Empty, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task IsProductFavorite_WhenUserMissing_ReturnsInvalidToken() {
        var handler = new IsProductFavoriteQueryHandler(RequestTestSender.Create(new ReadProductFavoriteStatusQueryHandler(
            new InMemoryFavoriteProductRepository())),
            CreateCurrentUserAccessService(user: null));

        Result<bool> result = await handler.Handle(
            new IsProductFavoriteQuery(Guid.NewGuid(), Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task IsProductFavorite_WithEmptyProductId_ReturnsValidationFailure() {
        var user = User.Create("is-empty-product-id@example.com", "hash");
        var handler = new IsProductFavoriteQueryHandler(RequestTestSender.Create(new ReadProductFavoriteStatusQueryHandler(
            new InMemoryFavoriteProductRepository())),
            CreateCurrentUserAccessService(user));

        Result<bool> result = await handler.Handle(
            new IsProductFavoriteQuery(user.Id.Value, Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("ProductId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task RemoveFavoriteProduct_DeletesExistingFavorite() {
        var user = User.Create("remove-favorite-product@example.com", "hash");
        Product product = CreateProduct(user.Id, "Pear");
        var favorite = FavoriteProduct.Create(user.Id, product.Id, "Snack");
        var repository = new InMemoryFavoriteProductRepository(product, [favorite]);
        var handler = new RemoveFavoriteProductCommandHandler(repository, CreateCurrentUserAccessService(user));

        Result result = await handler.Handle(
            new RemoveFavoriteProductCommand(user.Id.Value, favorite.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(repository.DeleteCalled);
    }

    [Fact]
    public async Task UpdateFavoriteProduct_WithExistingFavorite_UpdatesNameAndPreferredPortion() {
        var user = User.Create("update-favorite-product@example.com", "hash");
        Product product = CreateProduct(user.Id, "Cottage Cheese");
        var favorite = FavoriteProduct.Create(user.Id, product.Id, "Old name", 100);
        var repository = new InMemoryFavoriteProductRepository(product, [favorite]);
        var handler = new UpdateFavoriteProductCommandHandler(repository, CreateCurrentUserAccessService(user), repository);

        Result<FavoriteProductModel> result = await handler.Handle(
            new UpdateFavoriteProductCommand(user.Id.Value, favorite.Id.Value, "Evening snack", 180),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(repository.UpdateCalled);
        Assert.Equal("Evening snack", result.Value.Name);
        Assert.Equal(180, result.Value.PreferredPortionAmount);
    }

    [Fact]
    public async Task UpdateFavoriteProduct_WhenFavoriteMissing_ReturnsNotFound() {
        var user = User.Create("missing-update-favorite-product@example.com", "hash");
        var repository = new InMemoryFavoriteProductRepository();
        var handler = new UpdateFavoriteProductCommandHandler(repository, CreateCurrentUserAccessService(user), repository);

        Result<FavoriteProductModel> result = await handler.Handle(
            new UpdateFavoriteProductCommand(user.Id.Value, Guid.NewGuid(), "Missing", 120),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("FavoriteProduct.NotFound", result.Error.Code);
        Assert.False(repository.UpdateCalled);
    }

    [Fact]
    public async Task UpdateFavoriteProduct_WithEmptyUserId_ReturnsInvalidToken() {
        var repository = new InMemoryFavoriteProductRepository();
        var handler = new UpdateFavoriteProductCommandHandler(
            repository,
            CreateCurrentUserAccessService(User.Create("invalid-update-favorite-product@example.com", "hash")), repository);

        Result<FavoriteProductModel> result = await handler.Handle(
            new UpdateFavoriteProductCommand(Guid.Empty, Guid.NewGuid(), "Invalid", 120),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.False(repository.UpdateCalled);
    }

    [Fact]
    public async Task UpdateFavoriteProduct_WithEmptyFavoriteProductId_ReturnsValidationFailure() {
        var user = User.Create("update-empty-favorite-product-id@example.com", "hash");
        var repository = new InMemoryFavoriteProductRepository();
        var handler = new UpdateFavoriteProductCommandHandler(
            repository,
            CreateCurrentUserAccessService(user), repository);

        Result<FavoriteProductModel> result = await handler.Handle(
            new UpdateFavoriteProductCommand(user.Id.Value, Guid.Empty, "Invalid", 120),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("FavoriteProductId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
        Assert.False(repository.UpdateCalled);
    }

    [Fact]
    public async Task UpdateFavoriteProduct_WhenUserDeleted_ReturnsAccountDeleted() {
        var user = User.Create("deleted-update-favorite-product@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        Product product = CreateProduct(user.Id, "Deleted User Pear");
        var favorite = FavoriteProduct.Create(user.Id, product.Id, "Snack");
        var repository = new InMemoryFavoriteProductRepository(product, [favorite]);
        var handler = new UpdateFavoriteProductCommandHandler(repository, CreateCurrentUserAccessService(user), repository);

        Result<FavoriteProductModel> result = await handler.Handle(
            new UpdateFavoriteProductCommand(user.Id.Value, favorite.Id.Value, "Updated", 120),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.False(repository.UpdateCalled);
    }

    [Fact]
    public async Task RemoveFavoriteProduct_WhenFavoriteMissing_ReturnsNotFound() {
        var user = User.Create("missing-remove-favorite-product@example.com", "hash");
        var repository = new InMemoryFavoriteProductRepository();
        var handler = new RemoveFavoriteProductCommandHandler(repository, CreateCurrentUserAccessService(user));

        Result result = await handler.Handle(
            new RemoveFavoriteProductCommand(user.Id.Value, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("FavoriteProduct.NotFound", result.Error.Code);
        Assert.False(repository.DeleteCalled);
    }

    [Fact]
    public async Task RemoveFavoriteProduct_WithEmptyUserId_ReturnsInvalidToken() {
        var repository = new InMemoryFavoriteProductRepository();
        var handler = new RemoveFavoriteProductCommandHandler(
            repository,
            CreateCurrentUserAccessService(User.Create("invalid-remove-favorite-product@example.com", "hash")));

        Result result = await handler.Handle(
            new RemoveFavoriteProductCommand(Guid.Empty, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.False(repository.DeleteCalled);
    }

    [Fact]
    public async Task RemoveFavoriteProduct_WithEmptyFavoriteProductId_ReturnsValidationFailure() {
        var user = User.Create("remove-empty-favorite-product-id@example.com", "hash");
        var repository = new InMemoryFavoriteProductRepository();
        var handler = new RemoveFavoriteProductCommandHandler(
            repository,
            CreateCurrentUserAccessService(user));

        Result result = await handler.Handle(
            new RemoveFavoriteProductCommand(user.Id.Value, Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("FavoriteProductId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
        Assert.False(repository.DeleteCalled);
    }

    [Fact]
    public async Task RemoveFavoriteProduct_WhenUserMissing_ReturnsInvalidToken() {
        var userId = Guid.NewGuid();
        Product product = CreateProduct(new UserId(userId), "Missing User Pear");
        var favorite = FavoriteProduct.Create(new UserId(userId), product.Id, "Snack");
        var repository = new InMemoryFavoriteProductRepository(product, [favorite]);
        var handler = new RemoveFavoriteProductCommandHandler(repository, CreateCurrentUserAccessService(user: null));

        Result result = await handler.Handle(
            new RemoveFavoriteProductCommand(userId, favorite.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
        Assert.False(repository.DeleteCalled);
    }

    [Fact]
    public async Task FavoriteProductReadService_ExistsByProductIdAsync_DelegatesToReadRepository() {
        var userId = UserId.New();
        Product product = CreateProduct(userId, "Favorite Read Product");
        var favorite = FavoriteProduct.Create(userId, product.Id, "Snack", preferredPortionAmount: 80);
        var repository = new InMemoryFavoriteProductRepository(product, [favorite]);
        ISender service = RequestTestSender.Create(new ReadFavoriteProductsQueryHandler(repository), new ReadProductFavoriteStatusQueryHandler(repository));

        bool exists = await service.Send(new ReadProductFavoriteStatusQuery(product.Id, userId), CancellationToken.None);

        Assert.True(exists);
    }

    private static Product CreateProduct(UserId userId, string name) =>
        Product.Create(
            userId,
            name,
            MeasurementUnit.G,
            baseAmount: 100,
            defaultPortionAmount: 100,
            caloriesPerBase: 50,
            proteinsPerBase: 1,
            fatsPerBase: 1,
            carbsPerBase: 10,
            fiberPerBase: 1,
            alcoholPerBase: 0,
            visibility: Visibility.Private);

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryFavoriteProductRepository(
        Product? product = null,
        IReadOnlyList<FavoriteProduct>? favorites = null) : IFavoriteProductRepository, IFavoriteProductReadModelRepository, IFavoriteProductSourceReadService {
        private readonly List<FavoriteProduct> _favorites = favorites?.ToList() ?? [];
        public Task<Result<FavoriteProductSourceModel>> GetAccessibleAsync(ProductId id, UserId userId, int? expectedMeasurementRevision, CancellationToken cancellationToken = default) =>
            new SingleProductRepository(product).GetAccessibleAsync(id, userId, expectedMeasurementRevision, cancellationToken);

        public FavoriteProduct? AddedFavorite { get; private set; }
        public bool DeleteCalled { get; private set; }
        public bool UpdateCalled { get; private set; }

        public Task<FavoriteProduct> AddAsync(FavoriteProduct favorite, CancellationToken cancellationToken = default) {
            AddedFavorite = favorite;
            _favorites.Add(favorite);
            return Task.FromResult(favorite);
        }

        public Task DeleteAsync(FavoriteProduct favorite, CancellationToken cancellationToken = default) {
            DeleteCalled = true;
            _favorites.Remove(favorite);
            return Task.CompletedTask;
        }

        public Task UpdateAsync(FavoriteProduct favorite, CancellationToken cancellationToken = default) {
            UpdateCalled = true;
            return Task.CompletedTask;
        }

        public Task<FavoriteProduct?> GetByIdAsync(
            FavoriteProductId id,
            UserId userId,
            bool asTracking = false,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(_favorites.FirstOrDefault(f => f.Id == id && f.UserId == userId));

        public Task<FavoriteProduct?> GetByProductIdAsync(
            ProductId productId,
            UserId userId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(_favorites.FirstOrDefault(f => f.ProductId == productId && f.UserId == userId));

        public Task<bool> ExistsByProductIdAsync(
            ProductId productId,
            UserId userId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(_favorites.Any(f => f.ProductId == productId && f.UserId == userId));

        public Task<IReadOnlyList<FavoriteProduct>> GetAllAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<FavoriteProduct>>(_favorites.Where(f => f.UserId == userId).ToList());

        public Task<IReadOnlyList<FavoriteProductReadModel>> GetAllReadModelsAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<FavoriteProductReadModel>>([.. _favorites.Where(f => f.UserId == userId).Select(ToReadModel)]);

        public Task<IReadOnlyDictionary<ProductId, FavoriteProduct>> GetByProductIdsAsync(
            UserId userId,
            IReadOnlyCollection<ProductId> productIds,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyDictionary<ProductId, FavoriteProduct>>(
                _favorites.Where(f => f.UserId == userId && productIds.Contains(f.ProductId)).ToDictionary(f => f.ProductId));

        private FavoriteProductReadModel ToReadModel(FavoriteProduct favorite) =>
            new(
                favorite.Id.Value,
                favorite.ProductId.Value,
                favorite.UserId.Value,
                favorite.Name,
                favorite.CreatedAtUtc,
                product!.Name,
                product!.Brand,
                product!.Barcode,
                product!.UserId == favorite.UserId ? product!.Comment : null,
                product!.ImageUrl,
                product!.CaloriesPerBase,
                product!.ProteinsPerBase,
                product!.FatsPerBase,
                product!.CarbsPerBase,
                product!.FiberPerBase,
                product!.AlcoholPerBase,
                product!.ProductType,
                product!.BaseUnit,
                favorite.PreferredPortionAmount,
                product!.DefaultPortionAmount,
                product!.UserId.Value);

    }

    [ExcludeFromCodeCoverage]
    private sealed class SingleProductRepository(Product? product) : IFavoriteProductSourceReadService {
        public Task<Result<FavoriteProductSourceModel>> GetAccessibleAsync(ProductId id, UserId userId, int? expectedMeasurementRevision, CancellationToken cancellationToken = default) =>
            Task.FromResult(product is not null && product.Id == id
                ? Result.Success(TestProductOverview.From(product, userId))
                : Result.Failure<FavoriteProductSourceModel>(ProductErrors.NotFound(id.Value)));
    }

    private static ICurrentUserAccessService CreateCurrentUserAccessService(User? user) {
        ICurrentUserAccessService service = Substitute.For<ICurrentUserAccessService>();
        service
            .EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                UserId userId = call.Arg<UserId>();
                Error? error = user switch {
                    null => AuthenticationErrors.InvalidToken,
                    { Id: var id } when id != userId => AuthenticationErrors.InvalidToken,
                    { DeletedAt: not null } => UserAuthenticationErrors.AccountDeleted,
                    _ => null,
                };
                return Task.FromResult(error);
            });

        return service;
    }

}
