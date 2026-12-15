using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Commands.ChangeShoppingListItems;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Commands.UpdateShoppingList;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Mappings;

namespace FoodDiary.Modules.MealPlanning.Application.Tests.ShoppingLists;

public partial class ShoppingListsFeatureTests {

    [Fact]
    public async Task UpdateShoppingListCommandHandler_SavedProductSnapshotNeedsNoCatalogAccessAndKeepsItsUnit() {
        var user = User.Create("shopping-snapshot@example.test", "hash");
        var list = ShoppingList.Create(user.Id, "Weekly");
        var productId = ProductId.New();
        ShoppingListItem saved = list.AddItem("Milk", productId, 250, MeasurementUnit.Ml, "Dairy", isChecked: false, 0, "Cold");
        var repository = new SingleShoppingListRepository(list);
        var handler = new UpdateShoppingListCommandHandler(
            repository, CreateThrowingProductLookupService(), CreateCurrentUserAccessService(user));
        var input = new ShoppingListItemInput(saved.Id.Value, productId.Value, "Untrusted", 250, Unit: null,
            Category: null, Aisle: null, Note: null, IsChecked: true, CheckedOnUtc: null, SortOrder: 0);
        var command = new UpdateShoppingListCommand(user.Id.Value, list.Id.Value, Name: null, [input], list.ToModel().Revision);

        Result<ShoppingListModel> invalid = await handler.Handle(
            command with { Items = [input with { Unit = "Pcs" }] }, CancellationToken.None);
        ResultAssert.Failure(invalid);
        Assert.Equal("Validation.Invalid", invalid.Error.Code);
        Assert.False(repository.UpdateCalled);
        Assert.Equal(command.ExpectedRevision, list.ToModel().Revision);

        ShoppingListModel updated = ResultAssert.Success(await handler.Handle(command, CancellationToken.None));
        ShoppingListItemModel item = Assert.Single(updated.Items);
        Assert.Multiple(
            () => Assert.Equal(saved.Id.Value, item.Id),
            () => Assert.Equal(productId.Value, item.ProductId),
            () => Assert.Equal("Milk", item.Name),
            () => Assert.Equal("Ml", item.Unit),
            () => Assert.Equal("Dairy", item.Category),
            () => Assert.Equal("Cold", item.Aisle),
            () => Assert.True(item.IsChecked));
    }

    [Fact]
    public async Task ChangeShoppingListItems_WhenOnlyOneSlotRemains_RejectsWholeBatchAndAllowsOneItem() {
        var user = User.Create("shopping-append-capacity@example.com", "hash");
        var list = ShoppingList.Create(user.Id, "Weekly");
        for (int index = 0; index < ShoppingList.MaximumItemCount - 1; index++) {
            list.AddItem("Milk", productId: null, 1, unit: null, category: null, isChecked: false, index);
        }
        var repository = new SingleShoppingListRepository(list);
        var handler = new ChangeShoppingListItemsCommandHandler(repository, CreateCurrentUserAccessService(user));
        var item = new ShoppingListItemChange.NewItem("Bread", "one loaf");
        var batch = new ChangeShoppingListItemsCommand(
            user.Id.Value, list.Id.Value, list.ToModel().Revision, new ShoppingListItemChange.Append([item, item]));

        Result<ShoppingListModel> rejected = await handler.Handle(batch, CancellationToken.None);

        ResultAssert.Failure(rejected);
        Assert.Equal("Validation.Invalid", rejected.Error.Code);
        Assert.Equal(ShoppingList.MaximumItemCount - 1, list.Items.Count);

        Result<ShoppingListModel> accepted = await handler.Handle(
            batch with { Change = new ShoppingListItemChange.Append([item]) }, CancellationToken.None);

        ResultAssert.Success(accepted);
        Assert.Equal(ShoppingList.MaximumItemCount, accepted.Value.Items.Count);
    }

    [Fact]
    public async Task UpdateShoppingListCommandHandler_WhenFull_ReplacesItemsAtCapacity() {
        var user = User.Create("shopping-capacity@example.com", "hash");
        var list = ShoppingList.Create(user.Id, "Weekly");
        for (int index = 0; index < ShoppingList.MaximumItemCount; index++) {
            list.AddItem("Milk", productId: null, 1, unit: null, category: null, isChecked: false, index);
        }
        var repository = new SingleShoppingListRepository(list);
        var handler = new UpdateShoppingListCommandHandler(
            repository, new NoopProductLookupService(), CreateCurrentUserAccessService(user));
        ShoppingListItemInput[] replacements = [.. Enumerable.Range(0, ShoppingList.MaximumItemCount)
            .Select(index => new ShoppingListItemInput(
                Id: null, ProductId: null, "Bread", 1, Unit: null, Category: null,
                Aisle: null, Note: null, IsChecked: false, CheckedOnUtc: null, index))];

        Result<ShoppingListModel> result = await handler.Handle(
            new UpdateShoppingListCommand(user.Id.Value, list.Id.Value, "Weekly", replacements, list.ToModel().Revision),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(ShoppingList.MaximumItemCount, result.Value.Items.Count);
        Assert.All(result.Value.Items, item => Assert.Equal("Bread", item.Name));
        Assert.True(repository.UpdateCalled);
    }

    [Fact]
    public async Task UpdateShoppingListCommandHandler_WithEmptyShoppingListId_ReturnsValidationFailure() {
        var handler = new UpdateShoppingListCommandHandler(
            new NoopShoppingListRepository(),
            new NoopProductLookupService(),
            CreateCurrentUserAccessService(User.Create("user@example.com", "hash")));
        Result<ShoppingListModel> result = await handler.Handle(
            new UpdateShoppingListCommand(Guid.NewGuid(), Guid.Empty, "Weekly", Items: null, ExpectedRevision: new string('a', 64)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("ShoppingListId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task UpdateShoppingListCommandHandler_WithMissingUserId_ReturnsInvalidToken() {
        var handler = new UpdateShoppingListCommandHandler(
            new NoopShoppingListRepository(),
            new NoopProductLookupService(),
            CreateCurrentUserAccessService(User.Create("user@example.com", "hash")));

        Result<ShoppingListModel> result = await handler.Handle(
            new UpdateShoppingListCommand(UserId: null, Guid.NewGuid(), "Weekly", Items: null, ExpectedRevision: new string('a', 64)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task UpdateShoppingListCommandHandler_WithNothingToUpdate_ReturnsRequiredItems() {
        var handler = new UpdateShoppingListCommandHandler(
            new NoopShoppingListRepository(),
            new NoopProductLookupService(),
            CreateCurrentUserAccessService(User.Create("user@example.com", "hash")));

        Result<ShoppingListModel> result = await handler.Handle(
            new UpdateShoppingListCommand(Guid.NewGuid(), Guid.NewGuid(), Name: null, Items: null, ExpectedRevision: new string('a', 64)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Required", result.Error.Code);
        Assert.Contains("Items", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task UpdateShoppingListCommandHandler_WithNameOverDomainLimit_ReturnsValidationFailure() {
        var user = User.Create("shopping-update-long-name@example.com", "hash");
        var handler = new UpdateShoppingListCommandHandler(
            new NoopShoppingListRepository(),
            new NoopProductLookupService(),
            CreateCurrentUserAccessService(user));

        Result<ShoppingListModel> result = await handler.Handle(
            new UpdateShoppingListCommand(user.Id.Value, Guid.NewGuid(), new string('x', 129), Items: null, ExpectedRevision: new string('a', 64)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task UpdateShoppingListCommandHandler_WhenListIsMissing_ReturnsNotFound() {
        var user = User.Create("shopping-list-missing@example.com", "hash");
        var handler = new UpdateShoppingListCommandHandler(
            new NoopShoppingListRepository(),
            new NoopProductLookupService(),
            CreateCurrentUserAccessService(user));

        var shoppingListId = Guid.NewGuid();
        Result<ShoppingListModel> result = await handler.Handle(
            new UpdateShoppingListCommand(user.Id.Value, shoppingListId, "Weekly", Items: null, ExpectedRevision: new string('a', 64)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("ShoppingList.NotFound", result.Error.Code);
        Assert.Contains(shoppingListId.ToString(), result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task UpdateShoppingListCommandHandler_WithInaccessibleProduct_ReturnsProductNotAccessible() {
        var user = User.Create("shopping-owner@example.com", "hash");
        var list = ShoppingList.Create(user.Id, "Old");
        var handler = new UpdateShoppingListCommandHandler(
            new SingleShoppingListRepository(list),
            new NoopProductLookupService(),
            CreateCurrentUserAccessService(user));

        Result<ShoppingListModel> result = await handler.Handle(
            new UpdateShoppingListCommand(
                user.Id.Value,
                list.Id.Value,
                Name: null,
                [new ShoppingListItemInput(Id: null, ProductId: ProductId.New().Value, Name: null, Amount: 1, Unit: null, Category: null, Aisle: null, Note: null, IsChecked: false, CheckedOnUtc: null, SortOrder: null)],
                list.ToModel().Revision),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Product.NotAccessible", result.Error.Code);
    }

    [Fact]
    public async Task UpdateShoppingListCommandHandler_WithNameAndItems_ReplacesItemsAndReturnsModel() {
        var user = User.Create("shopping-update@example.com", "hash");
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
        var list = ShoppingList.Create(user.Id, "Old");
        list.AddItem("Old item", productId: null, 1, unit: null, category: null, isChecked: false, 1);
        var repository = new SingleShoppingListRepository(list);
        var handler = new UpdateShoppingListCommandHandler(
            repository,
            new ProductLookupService(product),
            CreateCurrentUserAccessService(user));

        Result<ShoppingListModel> result = await handler.Handle(
            new UpdateShoppingListCommand(
                user.Id.Value,
                list.Id.Value,
                "  Weekly groceries  ",
                [
                    new ShoppingListItemInput(Id: null, ProductId: product.Id.Value, Name: null, Amount: 2, Unit: null, Category: null, Aisle: null, Note: null, IsChecked: true, CheckedOnUtc: null, SortOrder: null),
                    new ShoppingListItemInput(Id: null, ProductId: null, Name: "  Apples  ", Amount: 3, Unit: "Pcs", Category: "Fruit", Aisle: null, Note: null, IsChecked: false, CheckedOnUtc: null, SortOrder: 7),
                ], list.ToModel().Revision),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(repository.UpdateCalled);
        Assert.Equal("Weekly groceries", result.Value.Name);
        Assert.Equal(2, result.Value.Items.Count);
        Assert.Contains(result.Value.Items, item =>
            item.ProductId == product.Id.Value &&
            string.Equals(item.Name, "Milk", StringComparison.Ordinal) &&
            string.Equals(item.Unit, "Ml", StringComparison.Ordinal) &&
            string.Equals(item.Category, "Dairy", StringComparison.Ordinal) &&
            item.SortOrder == 1);
        Assert.Contains(result.Value.Items, item =>
            item.ProductId is null &&
            string.Equals(item.Name, "Apples", StringComparison.Ordinal) &&
            string.Equals(item.Unit, "Pcs", StringComparison.Ordinal) &&
            string.Equals(item.Category, "Fruit", StringComparison.Ordinal) &&
            item.SortOrder == 7);
    }

    [Fact]
    public async Task UpdateShoppingListCommandHandler_OmittedUnitRetainsSnapshotOnlyForTheSameProduct() {
        var user = User.Create("shopping-snapshot@example.com", "hash");
        var product = Product.Create(user.Id, "Milk", MeasurementUnit.Pcs, 1, 1, 60, 3, 2, 5, 0, 0);
        var list = ShoppingList.Create(user.Id, "Weekly");
        ShoppingListItem retained = list.AddItem("Milk", product.Id, 250, MeasurementUnit.Ml, category: null, isChecked: false, 0);
        ShoppingListItem replaced = list.AddItem("Butter", ProductId.New(), 100, MeasurementUnit.G, category: null, isChecked: false, 1);
        var handler = new UpdateShoppingListCommandHandler(
            new SingleShoppingListRepository(list), new ProductLookupService(product), CreateCurrentUserAccessService(user));
        var item = new ShoppingListItemInput(retained.Id.Value, product.Id.Value, Name: null, 250, Unit: null, Category: null,
            Aisle: null, Note: null, IsChecked: true, CheckedOnUtc: null, 0);

        Result<ShoppingListModel> result = await handler.Handle(new UpdateShoppingListCommand(
            user.Id.Value, list.Id.Value, Name: null, [item, item with { Id = replaced.Id.Value, Amount = 2, SortOrder = 1 }],
            list.ToModel().Revision), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.True(retained.IsChecked),
            () => Assert.Equal(MeasurementUnit.Ml, retained.Unit),
            () => Assert.Equal(250, retained.Amount),
            () => Assert.Equal(MeasurementUnit.Pcs, replaced.Unit),
            () => Assert.Equal(2, replaced.Amount));
    }

    [Fact]
    public async Task UpdateShoppingListCommandHandler_WithExistingItemId_UpdatesExistingItem() {
        var user = User.Create("shopping-update-existing-item@example.com", "hash");
        var list = ShoppingList.Create(user.Id, "Weekly");
        ShoppingListItem existing = list.AddItem(
            "Milk",
            productId: null,
            1,
            MeasurementUnit.Ml,
            "Dairy",
            isChecked: false,
            1);
        var checkedOnUtc = new DateTime(2030, 3, 28, 10, 0, 0, DateTimeKind.Utc);
        var repository = new SingleShoppingListRepository(list);
        var handler = new UpdateShoppingListCommandHandler(
            repository,
            new NoopProductLookupService(),
            CreateCurrentUserAccessService(user));

        Result<ShoppingListModel> result = await handler.Handle(
            new UpdateShoppingListCommand(
                user.Id.Value,
                list.Id.Value,
                Name: null,
                [
                    new ShoppingListItemInput(existing.Id.Value, ProductId: null, "  Eggs  ", Amount: 12, Unit: "Pcs", Category: "Protein", Aisle: "A1", Note: "organic", IsChecked: true, checkedOnUtc, SortOrder: 3),
                ], list.ToModel().Revision),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(repository.UpdateCalled);
        ShoppingListItemModel item = Assert.Single(result.Value.Items);
        Assert.Equal(existing.Id.Value, item.Id);
        Assert.Equal("Eggs", item.Name);
        Assert.Equal(12, item.Amount);
        Assert.Equal("Pcs", item.Unit);
        Assert.Equal("Protein", item.Category);
        Assert.Equal("A1", item.Aisle);
        Assert.Equal("organic", item.Note);
        Assert.True(item.IsChecked);
        Assert.Equal(checkedOnUtc, item.CheckedOnUtc);
        Assert.Equal(3, item.SortOrder);
    }

    [Fact]
    public async Task UpdateShoppingListCommandHandler_WhenCheckedTimestampIsOmitted_PreservesExistingTimestamp() {
        var user = User.Create("shopping-preserve-checked-on@example.com", "hash");
        var list = ShoppingList.Create(user.Id, "Weekly");
        var checkedOnUtc = new DateTime(2026, 1, 1, 10, 0, 0, DateTimeKind.Utc);
        ShoppingListItem existing = list.AddItem(
            "Milk",
            productId: null,
            1,
            MeasurementUnit.Ml,
            "Dairy",
            isChecked: true,
            1,
            checkedOnUtc: checkedOnUtc);
        var repository = new SingleShoppingListRepository(list);
        var handler = new UpdateShoppingListCommandHandler(
            repository,
            new NoopProductLookupService(),
            CreateCurrentUserAccessService(user));

        Result<ShoppingListModel> result = await handler.Handle(
            new UpdateShoppingListCommand(
                user.Id.Value,
                list.Id.Value,
                Name: null,
                [
                    new ShoppingListItemInput(existing.Id.Value, ProductId: null, "Milk", Amount: 1, Unit: "Ml", Category: "Dairy", Aisle: null, Note: null, IsChecked: true, CheckedOnUtc: null, SortOrder: 1),
                ], list.ToModel().Revision),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(checkedOnUtc, Assert.Single(result.Value.Items).CheckedOnUtc);
    }

    [Fact]
    public async Task UpdateShoppingListCommandHandler_WithNameOnly_UpdatesWithoutReplacingItems() {
        var user = User.Create("shopping-update-name-only@example.com", "hash");
        var list = ShoppingList.Create(user.Id, "Old");
        list.AddItem("Milk", productId: null, 1, MeasurementUnit.Ml, "Dairy", isChecked: false, 1);
        var repository = new SingleShoppingListRepository(list);
        var handler = new UpdateShoppingListCommandHandler(
            repository,
            CreateThrowingProductLookupService(),
            CreateCurrentUserAccessService(user));

        Result<ShoppingListModel> result = await handler.Handle(
            new UpdateShoppingListCommand(user.Id.Value, list.Id.Value, "New", Items: null, list.ToModel().Revision),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(repository.UpdateCalled);
        Assert.Equal("New", result.Value.Name);
        Assert.Single(result.Value.Items);
    }
}
