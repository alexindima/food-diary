using System.Collections.ObjectModel;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Results;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.MealPlanning.Application.Common.Validation;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Services;

public static class ShoppingListItemBuilder {
    public static Task<Result<IReadOnlyList<ShoppingListItemData>>> BuildItemsAsync(
        IReadOnlyList<ShoppingListItemInput> items,
        UserId userId,
        IProductShoppingReadService productLookupService,
        CancellationToken cancellationToken) =>
        BuildItemsAsync(items, userId, productLookupService, existingList: null, allowUnlinkedProducts: false, cancellationToken);

    internal static async Task<Result<IReadOnlyList<ShoppingListItemData>>> BuildItemsAsync(
        IReadOnlyList<ShoppingListItemInput> items,
        UserId userId,
        IProductShoppingReadService productLookupService,
        ShoppingList? existingList,
        bool allowUnlinkedProducts,
        CancellationToken cancellationToken) {
        if (items.Count > ShoppingListInputLimits.ItemsMaxCount) {
            return Result.Failure<IReadOnlyList<ShoppingListItemData>>(ShoppingListInputLimits.TooManyItems);
        }

        if (items.Count == 0) {
            return Result.Success<IReadOnlyList<ShoppingListItemData>>([]);
        }

        var itemIds = new HashSet<Guid>();
        foreach (ShoppingListItemInput item in items) {
            if (item.Id is not { } id) {
                continue;
            }
            if (id == Guid.Empty || !itemIds.Add(id)) {
                string message = id == Guid.Empty ? "Id must not be empty." : "Item identifiers must be unique.";
                return Result.Failure<IReadOnlyList<ShoppingListItemData>>(Errors.Validation.Invalid(nameof(item.Id), message));
            }
        }

        // Only the same row of this user's list may reuse its saved product snapshot.
        // A second row for that product still needs independent access to the catalog.
        Dictionary<ShoppingListItemId, ShoppingListItem> savedItems = existingList?.Items.ToDictionary(row => row.Id) ?? [];
        Result<IReadOnlyList<ProductId>> productIdsResult = ParseProductIds(items, savedItems);
        if (productIdsResult.IsFailure) {
            return Result.Failure<IReadOnlyList<ShoppingListItemData>>(productIdsResult.Error);
        }

        IReadOnlyList<ProductId> productIds = productIdsResult.Value;

        IReadOnlyDictionary<ProductId, ProductShoppingSnapshot> products = productIds.Count == 0
            ? ReadOnlyDictionary<ProductId, ProductShoppingSnapshot>.Empty
            : await productLookupService.GetAccessibleByIdsAsync(productIds, userId, cancellationToken);
        if (allowUnlinkedProducts && existingList is null) {
            // A repeat can reuse the shopper's own text and quantities. Validate detached rows as custom items.
            items = items.Select(item => UnlinkIfNeeded(item, products)).ToArray();
        } else if (products.Count != productIds.Count) {
            ProductId missing = productIds.First(id => !products.ContainsKey(id));
            return Result.Failure<IReadOnlyList<ShoppingListItemData>>(ProductErrors.NotAccessible(missing.Value));
        }

        return BuildNormalizedItems(items, products, savedItems);
    }

    private static ShoppingListItemInput UnlinkIfNeeded(
        ShoppingListItemInput item,
        IReadOnlyDictionary<ProductId, ProductShoppingSnapshot> products) {
        if (item.ProductId is not { } id) {
            return item;
        }
        if (!products.TryGetValue(new ProductId(id), out ProductShoppingSnapshot? product)) {
            return item with { ProductId = null };
        }

        Result<MeasurementUnit?> unit = ParseUnit(item.Unit);
        return unit.IsSuccess && unit.Value is { } supplied && supplied != product.BaseUnit
            ? item with { ProductId = null }
            : item;
    }

    private static ShoppingListItem? RetainedProduct(
        ShoppingListItemInput item,
        IReadOnlyDictionary<ShoppingListItemId, ShoppingListItem> savedItems) =>
        item.Id is { } id && item.ProductId is { } productId &&
        savedItems.TryGetValue(new ShoppingListItemId(id), out ShoppingListItem? row) && row.ProductId?.Value == productId
            ? row
            : null;

    private static Result<IReadOnlyList<ProductId>> ParseProductIds(
        IReadOnlyList<ShoppingListItemInput> items,
        IReadOnlyDictionary<ShoppingListItemId, ShoppingListItem> savedItems) {
        var productIds = new HashSet<ProductId>();
        foreach (ShoppingListItemInput item in items) {
            Result<ProductId?> productIdResult = OptionalEntityIdValidator.Parse(
                item.ProductId,
                nameof(ShoppingListItemInput.ProductId),
                "ProductId",
                value => new ProductId(value));
            if (productIdResult.IsFailure) {
                return Result.Failure<IReadOnlyList<ProductId>>(productIdResult.Error);
            }

            if (productIdResult.Value.HasValue && RetainedProduct(item, savedItems) is null) {
                productIds.Add(productIdResult.Value.Value);
            }
        }

        return Result.Success<IReadOnlyList<ProductId>>(productIds.ToList());
    }

    private static Result<IReadOnlyList<ShoppingListItemData>> BuildNormalizedItems(
        IReadOnlyList<ShoppingListItemInput> items,
        IReadOnlyDictionary<ProductId, ProductShoppingSnapshot> products,
        IReadOnlyDictionary<ShoppingListItemId, ShoppingListItem> savedItems) {
        var normalized = new List<ShoppingListItemData>(items.Count);
        for (int index = 0; index < items.Count; index++) {
            ShoppingListItemInput item = items[index];
            ShoppingListItem? existing = RetainedProduct(item, savedItems);
            Result<ShoppingListItemData> itemResult = BuildItem(item, index, products, existing);
            if (itemResult.IsFailure) {
                return Result.Failure<IReadOnlyList<ShoppingListItemData>>(
                    itemResult.Error);
            }

            normalized.Add(itemResult.Value);
        }

        return Result.Success<IReadOnlyList<ShoppingListItemData>>(normalized);
    }

    private static Result<ShoppingListItemData> BuildItem(
        ShoppingListItemInput item,
        int index,
        IReadOnlyDictionary<ProductId, ProductShoppingSnapshot> products,
        ShoppingListItem? existing) {
        Error? textError = ValidateText(item);
        if (textError is not null) {
            return Result.Failure<ShoppingListItemData>(textError);
        }

        Error? amountError = ValidateAmount(item);
        if (amountError is not null) {
            return Result.Failure<ShoppingListItemData>(amountError);
        }

        Error? checkedOnUtcError = ValidateCheckedOnUtc(item);
        if (checkedOnUtcError is not null) {
            return Result.Failure<ShoppingListItemData>(checkedOnUtcError);
        }

        return item.ProductId.HasValue
            ? BuildProductItem(item, index, products, existing)
            : BuildCustomItem(item, index);
    }

    private static Error? ValidateAmount(ShoppingListItemInput item) {
        if (item.Amount.HasValue && (double.IsNaN(item.Amount.Value) || double.IsInfinity(item.Amount.Value))) {
            return Errors.Validation.Invalid(nameof(item.Amount), "Amount must be a finite number.");
        }

        return item.Amount is <= 0 or > ShoppingListInputLimits.AmountMaxValue
            ? Errors.Validation.Invalid(nameof(item.Amount), ShoppingListInputLimits.AmountRangeErrorMessage)
            : null;
    }

    private static Error? ValidateCheckedOnUtc(ShoppingListItemInput item) {
        return item.CheckedOnUtc?.Kind == DateTimeKind.Unspecified
            ? Errors.Validation.Invalid(nameof(item.CheckedOnUtc), "CheckedOnUtc must include timezone information.")
            : null;
    }

    private static Error? ValidateText(ShoppingListItemInput item) {
        if (!item.ProductId.HasValue && item.Name?.Trim().Length > ShoppingListInputLimits.ItemNameMaxLength) {
            return Errors.Validation.Invalid(nameof(item.Name), $"Name must be at most {ShoppingListInputLimits.ItemNameMaxLength} characters.");
        }

        if (item.Category?.Trim().Length > ShoppingListInputLimits.CategoryMaxLength) {
            return Errors.Validation.Invalid(nameof(item.Category), $"Category must be at most {ShoppingListInputLimits.CategoryMaxLength} characters.");
        }

        if (item.Aisle?.Trim().Length > ShoppingListInputLimits.CategoryMaxLength) {
            return Errors.Validation.Invalid(nameof(item.Aisle), $"Aisle must be at most {ShoppingListInputLimits.CategoryMaxLength} characters.");
        }

        return item.Note?.Trim().Length > ShoppingListInputLimits.NoteMaxLength
            ? Errors.Validation.Invalid(nameof(item.Note), $"Note must be at most {ShoppingListInputLimits.NoteMaxLength} characters.")
            : null;
    }

    private static Result<ShoppingListItemData> BuildProductItem(
        ShoppingListItemInput item,
        int index,
        IReadOnlyDictionary<ProductId, ProductShoppingSnapshot> products,
        ShoppingListItem? existing) {
        Result<ProductId?> productIdResult = OptionalEntityIdValidator.Parse(
            item.ProductId,
            nameof(ShoppingListItemInput.ProductId),
            "ProductId",
            value => new ProductId(value));
        if (productIdResult.IsFailure) {
            return Result.Failure<ShoppingListItemData>(productIdResult.Error);
        }

        ProductId productId = productIdResult.Value!.Value;
        // Keep the original name, unit and category even if the catalog changed or became private.
        string name;
        MeasurementUnit? unit;
        string? category;
        if (existing is not null) {
            name = existing.Name;
            unit = existing.Unit;
            category = item.Category ?? existing.Category;
        } else {
            ProductShoppingSnapshot product = products[productId];
            name = product.Name;
            unit = product.BaseUnit;
            category = item.Category ?? product.Category;
        }
        Result<MeasurementUnit?> requestedUnit = ParseUnit(item.Unit);
        if (requestedUnit.IsFailure) {
            return Result.Failure<ShoppingListItemData>(requestedUnit.Error);
        }
        if (requestedUnit.Value is { } supplied && supplied != unit) {
            return Result.Failure<ShoppingListItemData>(
                Errors.Validation.Invalid(nameof(item.Unit), "Unit must match the linked shopping list item or new product."));
        }

        return Result.Success(new ShoppingListItemData(
            ToItemId(item.Id),
            name,
            productId,
            item.Amount,
            unit,
            category,
            item.Aisle ?? item.Category ?? existing?.Aisle ?? category,
            item.Note,
            item.IsChecked,
            item.CheckedOnUtc,
            ResolveSortOrder(item, index)));
    }

    private static Result<ShoppingListItemData> BuildCustomItem(ShoppingListItemInput item, int index) {
        if (string.IsNullOrWhiteSpace(item.Name)) {
            return Result.Failure<ShoppingListItemData>(Errors.Validation.Required(nameof(item.Name)));
        }

        Result<MeasurementUnit?> unitResult = ParseUnit(item.Unit);
        if (unitResult.IsFailure) {
            return Result.Failure<ShoppingListItemData>(unitResult.Error);
        }

        return Result.Success(new ShoppingListItemData(
            ToItemId(item.Id),
            item.Name.Trim(),
            ProductId: null,
            item.Amount,
            unitResult.Value,
            item.Category,
            item.Aisle ?? item.Category,
            item.Note,
            item.IsChecked,
            item.CheckedOnUtc,
            ResolveSortOrder(item, index)));
    }

    private static Result<MeasurementUnit?> ParseUnit(string? value) {
        return EnumValueParser.ParseOptional<MeasurementUnit>(
            value,
            nameof(ShoppingListItemInput.Unit),
            "Unknown measurement unit value.");
    }

    private static int ResolveSortOrder(ShoppingListItemInput item, int index) {
        // Generated lists start at zero. Reposting an existing row must keep its position and revision.
        if (item.Id.HasValue && item.SortOrder == 0) {
            return 0;
        }

        return item.SortOrder is > 0 ? item.SortOrder.Value : index + 1;
    }

    private static ShoppingListItemId? ToItemId(Guid? id) =>
        id.HasValue ? new ShoppingListItemId(id.Value) : null;
}
