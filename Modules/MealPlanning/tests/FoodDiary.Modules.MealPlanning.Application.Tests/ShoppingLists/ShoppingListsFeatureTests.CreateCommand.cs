using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Commands.CreateShoppingList;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;

namespace FoodDiary.Modules.MealPlanning.Application.Tests.ShoppingLists;

public partial class ShoppingListsFeatureTests {

    [Fact]
    public async Task CreateShoppingListCommandHandler_WithMissingUserId_ReturnsInvalidToken() {
        var handler = new CreateShoppingListCommandHandler(
            new RecordingShoppingListRepository(),
            CreateThrowingProductLookupService(),
            CreateCurrentUserAccessService(User.Create("shopping-create@example.com", "hash")));

        Result<ShoppingListModel> result = await handler.Handle(
            new CreateShoppingListCommand(UserId: null, "Weekly", []),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task CreateShoppingListCommandHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("deleted-shopping-create@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var handler = new CreateShoppingListCommandHandler(
            new RecordingShoppingListRepository(),
            CreateThrowingProductLookupService(),
            CreateCurrentUserAccessService(user));

        Result<ShoppingListModel> result = await handler.Handle(new CreateShoppingListCommand(user.Id.Value, "Weekly", []), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task CreateShoppingListCommandHandler_WithEmptyName_ReturnsRequiredError() {
        var user = User.Create("shopping-empty-name@example.com", "hash");
        var handler = new CreateShoppingListCommandHandler(
            new RecordingShoppingListRepository(),
            CreateThrowingProductLookupService(),
            CreateCurrentUserAccessService(user));

        Result<ShoppingListModel> result = await handler.Handle(
            new CreateShoppingListCommand(user.Id.Value, " ", []),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Required", result.Error.Code);
    }

    [Fact]
    public async Task CreateShoppingListCommandHandler_WithNameOverDomainLimit_ReturnsValidationFailure() {
        var user = User.Create("shopping-long-name@example.com", "hash");
        var handler = new CreateShoppingListCommandHandler(
            new RecordingShoppingListRepository(),
            CreateThrowingProductLookupService(),
            CreateCurrentUserAccessService(user));

        Result<ShoppingListModel> result = await handler.Handle(
            new CreateShoppingListCommand(user.Id.Value, new string('x', 129), []),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task CreateShoppingListCommandHandler_WithInaccessibleProduct_ReturnsProductNotAccessible() {
        var user = User.Create("shopping-inaccessible-product@example.com", "hash");
        var handler = new CreateShoppingListCommandHandler(
            new RecordingShoppingListRepository(),
            new NoopProductLookupService(),
            CreateCurrentUserAccessService(user));

        Result<ShoppingListModel> result = await handler.Handle(
            new CreateShoppingListCommand(
                user.Id.Value,
                "Weekly",
                [new ShoppingListItemInput(Id: null, ProductId: ProductId.New().Value, Name: null, Amount: 1, Unit: null, Category: null, Aisle: null, Note: null, IsChecked: false, CheckedOnUtc: null, SortOrder: null)]),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Product.NotAccessible", result.Error.Code);
    }

    [Fact]
    public async Task CreateShoppingListCommandHandler_RepeatDetachesOnlyUnavailableAndUnitChangedRows() {
        var user = User.Create("shopping-repeat@example.com", "hash");
        var missing = ProductId.New();
        var milk = ProductId.New();
        var repository = new RecordingShoppingListRepository();
        IProductShoppingReadService lookup = Substitute.For<IProductShoppingReadService>();
        IReadOnlyDictionary<ProductId, ProductShoppingSnapshot> products = new Dictionary<ProductId, ProductShoppingSnapshot> {
            [milk] = new(milk, "Milk", MeasurementUnit.Ml, "Dairy"),
        };
        lookup.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<ProductId>>(), user.Id, CancellationToken.None).Returns(products);
        var handler = new CreateShoppingListCommandHandler(repository, lookup, CreateCurrentUserAccessService(user));
        var oldMilk = new ShoppingListItemInput(Id: null, milk.Value, "Cartons", 2, "Pcs", "Dairy", "Cold", "Large",
            IsChecked: false, CheckedOnUtc: null, SortOrder: 1);
        var command = new CreateShoppingListCommand(user.Id.Value, "Weekly", [
            oldMilk,
            oldMilk with { ProductId = missing.Value, Name = "Yogurt", Amount = 250, Unit = "G", SortOrder = 2 },
            oldMilk with { Name = "Old name", Amount = 500, Unit = "ML", SortOrder = 3 },
            oldMilk with { ProductId = null, Name = "Bread", SortOrder = 4 },
        ], AllowUnlinkedProducts: true);

        Result<ShoppingListModel> result = await handler.Handle(command, CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(repository.AddedList);
        Assert.Collection(result.Value.Items,
            row => {
                Assert.Null(row.ProductId);
                Assert.Equal("Cartons", row.Name);
                Assert.Equal(2, row.Amount);
                Assert.Equal("Pcs", row.Unit);
                Assert.Equal("Dairy", row.Category);
                Assert.Equal("Cold", row.Aisle);
                Assert.Equal("Large", row.Note);
            },
            row => {
                Assert.Null(row.ProductId);
                Assert.Equal("Yogurt", row.Name);
                Assert.Equal(250, row.Amount);
                Assert.Equal("G", row.Unit);
            },
            row => {
                Assert.Equal(milk.Value, row.ProductId);
                Assert.Equal("Milk", row.Name);
                Assert.Equal("Ml", row.Unit);
            },
            row => {
                Assert.Null(row.ProductId);
                Assert.Equal("Bread", row.Name);
            });
        await lookup.Received(1).GetAccessibleByIdsAsync(
            Arg.Is<IEnumerable<ProductId>>(ids => ids.Count() == 2 && ids.Contains(milk) && ids.Contains(missing)),
            user.Id, CancellationToken.None);
    }

    [Theory]
    [InlineData(0, "Pcs", "Validation.Required")]
    [InlineData(257, "Pcs", "Validation.Invalid")]
    [InlineData(3, "unknown", "Validation.Invalid")]
    public async Task CreateShoppingListCommandHandler_RepeatRejectsInvalidCustomDataBeforeWriting(
        int length, string unit, string error) {
        var user = User.Create("shopping-invalid-repeat@example.com", "hash");
        var repository = new RecordingShoppingListRepository();
        var handler = new CreateShoppingListCommandHandler(repository, new NoopProductLookupService(), CreateCurrentUserAccessService(user));
        var invalid = new ShoppingListItemInput(Id: null, ProductId.New().Value, new string('x', length), 1, unit,
            Category: null, Aisle: null, Note: null, IsChecked: false, CheckedOnUtc: null, SortOrder: 2);
        var command = new CreateShoppingListCommand(user.Id.Value, "Weekly", [
            invalid with { ProductId = null, Name = "Bread", Unit = "Pcs", SortOrder = 1 },
            invalid,
        ], AllowUnlinkedProducts: true);

        Result<ShoppingListModel> result = await handler.Handle(command, CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal(error, result.Error.Code);
        Assert.Null(repository.AddedList);
    }

    [Fact]
    public async Task CreateShoppingListCommandHandler_WithNameAndItems_AddsListAndReturnsModel() {
        var user = User.Create("shopping-create-ok@example.com", "hash");
        var product = Product.Create(
            user.Id,
            "Milk",
            MeasurementUnit.Ml,
            100,
            250,
            60,
            3,
            2,
            5,
            0,
            0,
            category: "Dairy");
        var repository = new RecordingShoppingListRepository();
        var handler = new CreateShoppingListCommandHandler(
            repository,
            new ProductLookupService(product),
            CreateCurrentUserAccessService(user));

        Result<ShoppingListModel> result = await handler.Handle(
            new CreateShoppingListCommand(
                user.Id.Value,
                "  Weekly  ",
                [
                    new ShoppingListItemInput(Id: null, ProductId: product.Id.Value, Name: null, Amount: 2, Unit: null, Category: null, Aisle: null, Note: null, IsChecked: true, CheckedOnUtc: null, SortOrder: null),
                    new ShoppingListItemInput(Id: null, ProductId: null, Name: "  Apples  ", Amount: 3, Unit: "Pcs", Category: "Fruit", Aisle: null, Note: null, IsChecked: false, CheckedOnUtc: null, SortOrder: 9),
                ]),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(repository.AddedList);
        Assert.Equal("Weekly", result.Value.Name);
        Assert.Equal(2, result.Value.Items.Count);
        Assert.Contains(result.Value.Items, item =>
            item.ProductId == product.Id.Value &&
            string.Equals(item.Name, "Milk", StringComparison.Ordinal) &&
            item.IsChecked);
        Assert.Contains(result.Value.Items, item =>
            item.ProductId is null &&
            string.Equals(item.Name, "Apples", StringComparison.Ordinal) &&
            string.Equals(item.Unit, "Pcs", StringComparison.Ordinal) &&
            item.SortOrder == 9);
    }
}
