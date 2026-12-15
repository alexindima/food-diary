using System.Globalization;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Domain.Events;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;

namespace FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;

public sealed class ShoppingList : AggregateRoot<ShoppingListId> {
    public const int MaximumItemCount = 500;
    private const int NameMaxLength = 128;
    private readonly List<ShoppingListItem> _items = [];

    public UserId UserId { get; private set; }
    public string Name { get; private set; } = string.Empty;

    public IReadOnlyCollection<ShoppingListItem> Items => _items.AsReadOnly();

    private ShoppingList() {
    }

    public static ShoppingList CreateForPlan(UserId userId, string planName) {
        ArgumentNullException.ThrowIfNull(planName);
        if (planName.Length <= NameMaxLength) {
            return Create(userId, planName);
        }

        // Leave the source plan unchanged and avoid cutting a Unicode text element.
        int length = 0;
        while (length < NameMaxLength - 1) {
            int next = length + StringInfo.GetNextTextElementLength(planName.AsSpan(length));
            if (next >= NameMaxLength) {
                break;
            }
            length = next;
        }
        return Create(userId, string.Concat(planName.AsSpan(0, length).TrimEnd(), "…"));
    }

    public static ShoppingList Create(UserId userId, string name) {
        EnsureUserId(userId);

        string normalizedName = NormalizeRequiredName(name);
        var list = new ShoppingList {
            Id = ShoppingListId.New(),
            UserId = userId,
            Name = normalizedName,
        };
        list.SetCreated();
        return list;
    }

    public void UpdateName(string name) {
        string normalizedName = NormalizeRequiredName(name);
        if (string.Equals(Name, normalizedName, StringComparison.Ordinal)) {
            return;
        }

        string previousName = Name;
        Name = normalizedName;
        SetModified();
        RaiseDomainEvent(new ShoppingListNameUpdatedDomainEvent(Id, previousName, Name));
    }

    public void ClearItems() {
        if (_items.Count == 0) {
            return;
        }

        int clearedItemsCount = _items.Count;
        _items.Clear();
        SetModified();
        RaiseDomainEvent(new ShoppingListItemsClearedDomainEvent(Id, clearedItemsCount));
    }

    public ShoppingListItem? FindItem(ShoppingListItemId id) =>
        _items.FirstOrDefault(item => item.Id == id);

    public bool SetItemChecked(ShoppingListItemId id, bool isChecked) {
        ShoppingListItem? item = FindItem(id);
        if (item is null) {
            return false;
        }
        if (item.SetChecked(isChecked)) {
            SetModified();
        }
        return true;
    }

    public void RemoveItemsExcept(IReadOnlySet<ShoppingListItemId> itemIdsToKeep) {
        ArgumentNullException.ThrowIfNull(itemIdsToKeep);

        int removedCount = _items.RemoveAll(item => !itemIdsToKeep.Contains(item.Id));
        if (removedCount == 0) {
            return;
        }

        SetModified();
    }

    public ShoppingListItem AddItem(
        string name,
        ProductId? productId,
        double? amount,
        MeasurementUnit? unit,
        string? category,
        bool isChecked,
        int sortOrder,
        string? aisle = null,
        string? note = null,
        DateTime? checkedOnUtc = null,
        ShoppingListItemId? id = null) {
        if (_items.Count >= MaximumItemCount) {
            throw new InvalidOperationException($"A shopping list must contain at most {MaximumItemCount} items.");
        }

        if (id is { } itemId && FindItem(itemId) is not null) {
            throw new ArgumentException("Item identifiers must be unique within a shopping list.", nameof(id));
        }

        var item = ShoppingListItem.Create(
            Id,
            name,
            productId,
            amount,
            unit,
            category,
            isChecked,
            sortOrder,
            aisle,
            note,
            checkedOnUtc,
            id);
        _items.Add(item);
        SetModified();
        RaiseDomainEvent(new ShoppingListItemAddedDomainEvent(
            Id,
            item.Id,
            item.ProductId,
            item.Name,
            item.Amount,
            item.Unit,
            item.Category,
            item.Aisle,
            item.Note,
            item.IsChecked,
            item.CheckedOnUtc,
            item.SortOrder));
        return item;
    }

    public ShoppingListItem AddItemWithQuantity(
        string name, ProductId? productId, ShoppingQuantity quantity, string? category, bool isChecked, int sortOrder,
        string? aisle = null, string? note = null, DateTime? checkedOnUtc = null, ShoppingListItemId? id = null) {
        ArgumentNullException.ThrowIfNull(quantity);
        return AddItem(name, productId, quantity.Amount, quantity.Unit, category, isChecked, sortOrder, aisle, note, checkedOnUtc, id);
    }

    private static string NormalizeRequiredName(string value) {
        if (string.IsNullOrWhiteSpace(value)) {
            throw new ArgumentException("Shopping list name is required.", nameof(value));
        }

        string normalized = value.Trim();
        return normalized.Length > NameMaxLength
            ? throw new ArgumentOutOfRangeException(nameof(value), $"Shopping list name must be at most {NameMaxLength} characters.")
            : normalized;
    }

    private static void EnsureUserId(UserId userId) {
        if (userId == UserId.Empty) {
            throw new ArgumentException("UserId is required.", nameof(userId));
        }
    }
}
