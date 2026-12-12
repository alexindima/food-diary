using ProductIdType = FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids.ProductId;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using System.Globalization;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;

namespace FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;

public sealed class ShoppingListItem : Entity<ShoppingListItemId> {
    private const int NameMaxLength = 256;
    private const int CategoryMaxLength = 128;
    private const int NoteMaxLength = 512;
    private const double MaxAmount = ShoppingQuantity.MaximumAmount;
    private readonly List<ShoppingListItemSource> _sources = [];

    public ShoppingListId ShoppingListId { get; private set; }
    public ProductId? ProductId { get; private set; }
    public string Name { get; private set; } = string.Empty;
    public double? Amount { get; private set; }
    public MeasurementUnit? Unit { get; private set; }
    public string? Category { get; private set; }
    public string? Aisle { get; private set; }
    public string? Note { get; private set; }
    public bool IsChecked { get; private set; }
    public DateTime? CheckedOnUtc { get; private set; }
    public int SortOrder { get; private set; }

    public ShoppingList ShoppingList { get; } = null!;
    public IReadOnlyCollection<ShoppingListItemSource> Sources => _sources.AsReadOnly();

    private ShoppingListItem() {
    }

    public static ShoppingListItem CreateWithQuantity(
        ShoppingListId shoppingListId, string name, ProductId? productId, ShoppingQuantity quantity, string? category,
        bool isChecked, int sortOrder, string? aisle = null, string? note = null, DateTime? checkedOnUtc = null, ShoppingListItemId? id = null) {
        ArgumentNullException.ThrowIfNull(quantity);
        return Create(shoppingListId, name, productId, quantity.Amount, quantity.Unit, category, isChecked, sortOrder, aisle, note, checkedOnUtc, id);
    }

    public void UpdateWithQuantity(
        string name, ProductId? productId, ShoppingQuantity quantity, string? category, string? aisle, string? note,
        bool isChecked, DateTime? checkedOnUtc, int sortOrder) {
        ArgumentNullException.ThrowIfNull(quantity);
        UpdateDetails(name, productId, quantity.Amount, quantity.Unit, category, aisle, note, isChecked, checkedOnUtc, sortOrder);
    }

    public ShoppingListItemSource AddMealPlanSourceWithQuantity(
        MealPlanId mealPlanId, MealPlanMealId mealPlanMealId, RecipeId recipeId, string label, int dayNumber,
        string mealType, ShoppingSourceQuantity quantity) {
        ArgumentNullException.ThrowIfNull(quantity);
        return AddMealPlanSource(mealPlanId, mealPlanMealId, recipeId, label, dayNumber, mealType, quantity.Amount, quantity.Unit);
    }

    public static ShoppingListItem Create(
        ShoppingListId shoppingListId,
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
        EnsureShoppingListId(shoppingListId);
        EnsureProductId(productId);
        EnsureItemId(id);
        if (unit.HasValue) {
            DomainGuard.Defined(unit.Value, nameof(unit));
        }
        string normalizedName = NormalizeRequiredName(name);
        double? normalizedAmount = NormalizeOptionalAmount(amount, nameof(amount));
        string? normalizedCategory = NormalizeOptionalText(category, CategoryMaxLength, nameof(category));
        string? normalizedAisle = NormalizeOptionalText(aisle, CategoryMaxLength, nameof(aisle));
        string? normalizedNote = NormalizeOptionalText(note, NoteMaxLength, nameof(note));

        if (sortOrder < 0) {
            throw new ArgumentOutOfRangeException(nameof(sortOrder), "Sort order must be non-negative.");
        }

        var item = new ShoppingListItem {
            Id = id ?? ShoppingListItemId.New(),
            ShoppingListId = shoppingListId,
            ProductId = productId,
            Name = normalizedName,
            Amount = normalizedAmount,
            Unit = unit,
            Category = normalizedCategory,
            Aisle = normalizedAisle,
            Note = normalizedNote,
            IsChecked = isChecked,
            CheckedOnUtc = ResolveCheckedOnUtc(isChecked, checkedOnUtc, existingCheckedOnUtc: null),
            SortOrder = sortOrder,
        };
        item.SetCreated();
        return item;
    }

    public void UpdateDetails(
        string name,
        ProductId? productId,
        double? amount,
        MeasurementUnit? unit,
        string? category,
        string? aisle,
        string? note,
        bool isChecked,
        DateTime? checkedOnUtc,
        int sortOrder) {
        EnsureProductId(productId);
        if (unit.HasValue) {
            DomainGuard.Defined(unit.Value, nameof(unit));
        }

        if (sortOrder < 0) {
            throw new ArgumentOutOfRangeException(nameof(sortOrder), "Sort order must be non-negative.");
        }

        string normalizedName = NormalizeRequiredName(name);
        double? normalizedAmount = NormalizeOptionalAmount(amount, nameof(amount));
        string? normalizedCategory = NormalizeOptionalText(category, CategoryMaxLength, nameof(category));
        string? normalizedAisle = NormalizeOptionalText(aisle, CategoryMaxLength, nameof(aisle));
        string? normalizedNote = NormalizeOptionalText(note, NoteMaxLength, nameof(note));
        DateTime? normalizedCheckedOnUtc = ResolveCheckedOnUtc(isChecked, checkedOnUtc, CheckedOnUtc);

        ProductId = productId;
        Name = normalizedName;
        Amount = normalizedAmount;
        Unit = unit;
        Category = normalizedCategory;
        Aisle = normalizedAisle;
        Note = normalizedNote;
        IsChecked = isChecked;
        CheckedOnUtc = normalizedCheckedOnUtc;
        SortOrder = sortOrder;
        SetModified();
    }

    internal bool SetChecked(bool isChecked) {
        if (IsChecked == isChecked) {
            return false;
        }
        IsChecked = isChecked;
        CheckedOnUtc = ResolveCheckedOnUtc(isChecked, checkedOnUtc: null, CheckedOnUtc);
        SetModified();
        return true;
    }

    public ShoppingListItemSource AddMealPlanSource(
        MealPlanId mealPlanId,
        MealPlanMealId mealPlanMealId,
        RecipeId recipeId,
        string label,
        int dayNumber,
        string mealType,
        double amount,
        MeasurementUnit? unit) {
        var source = ShoppingListItemSource.CreateMealPlanSource(
            Id,
            mealPlanId,
            mealPlanMealId,
            recipeId,
            label,
            dayNumber,
            mealType,
            amount,
            unit);
        _sources.Add(source);
        SetModified();
        return source;
    }

    private static string NormalizeRequiredName(string value) {
        if (string.IsNullOrWhiteSpace(value)) {
            throw new ArgumentException("Name is required.", nameof(value));
        }

        string normalized = value.Trim();
        return normalized.Length > NameMaxLength
            ? throw new ArgumentOutOfRangeException(nameof(value), $"Name must be at most {NameMaxLength} characters.")
            : normalized;
    }

    private static string? NormalizeOptionalText(string? value, int maxLength, string paramName) {
        if (string.IsNullOrWhiteSpace(value)) {
            return null;
        }

        string normalized = value.Trim();
        return normalized.Length > maxLength
            ? throw new ArgumentOutOfRangeException(paramName, string.Create(CultureInfo.InvariantCulture, $"Value must be at most {maxLength} characters."))
            : normalized;
    }

    private static double? NormalizeOptionalAmount(double? value, string paramName) {
        if (!value.HasValue) {
            return null;
        }

        if (double.IsNaN(value.Value) || double.IsInfinity(value.Value)) {
            throw new ArgumentOutOfRangeException(paramName, "Amount must be a finite number.");
        }

        return value.Value is <= 0 or > MaxAmount
            ? throw new ArgumentOutOfRangeException(paramName, string.Create(CultureInfo.InvariantCulture, $"Amount must be in range (0, {MaxAmount}]."))
            : value.Value;
    }

    private static DateTime? ResolveCheckedOnUtc(
        bool isChecked,
        DateTime? checkedOnUtc,
        DateTime? existingCheckedOnUtc) {
        if (!isChecked) {
            return null;
        }

        return checkedOnUtc.HasValue
            ? DomainGuard.RequiredUtc(checkedOnUtc.Value, nameof(checkedOnUtc))
            : existingCheckedOnUtc ?? DomainTime.UtcNow;
    }

    private static void EnsureShoppingListId(ShoppingListId shoppingListId) {
        if (shoppingListId == ShoppingListId.Empty) {
            throw new ArgumentException("ShoppingListId is required.", nameof(shoppingListId));
        }
    }

    private static void EnsureProductId(ProductId? productId) {
        if (productId == ProductIdType.Empty) {
            throw new ArgumentException("ProductId cannot be empty.", nameof(productId));
        }
    }

    private static void EnsureItemId(ShoppingListItemId? id) {
        if (id == ShoppingListItemId.Empty) {
            throw new ArgumentException("ShoppingListItemId cannot be empty.", nameof(id));
        }
    }
}
