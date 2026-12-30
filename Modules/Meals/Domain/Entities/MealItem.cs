using ProductIdType = FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids.ProductId;
using RecipeIdType = FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids.RecipeId;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using System.Globalization;
using FoodDiary.Domain.Primitives;

namespace FoodDiary.Modules.Meals.Domain.Entities;

public sealed class MealItem : Entity<MealItemId> {
    private const double MaxAmount = 1_000_000d;
    private const double ComparisonEpsilon = 0.000001d;
    private const int SnapshotNameMaxLength = 256;
    private const int SnapshotUnitMaxLength = 32;
    private const int SnapshotImageUrlMaxLength = 2048;

    public MealId MealId { get; private set; }

    public ProductId? ProductId { get; private set; }
    public RecipeId? RecipeId { get; private set; }
    public MealAiItemId? SourceAiItemId { get; private set; }
    public MealItemOrigin Origin { get; private set; } = MealItemOrigin.Manual;

    public double Amount { get; private set; }
    public int SnapshotProductRevision { get; private set; }
    public ProductNutrient SnapshotUnknownNutrients { get; private set; }
    public string? SnapshotName { get; private set; }
    public string? SnapshotImageUrl { get; private set; }
    public string? SnapshotUnit { get; private set; }
    public double? SnapshotBaseAmount { get; private set; }
    public double? SnapshotRecipeGramsPerServing { get; private set; }
    public double? SnapshotCaloriesPerBase { get; private set; }
    public double? SnapshotProteinsPerBase { get; private set; }
    public double? SnapshotFatsPerBase { get; private set; }
    public double? SnapshotCarbsPerBase { get; private set; }
    public double? SnapshotFiberPerBase { get; private set; }
    public double? SnapshotAlcoholPerBase { get; private set; }

    public Meal Meal { get; } = null!;

    private MealItem() { }

    internal static MealItem CreateWithProduct(MealId mealId, ProductId productId, ProductUnitQuantity amount) {
        EnsureMealId(mealId);
        EnsureProductId(productId);
        ArgumentNullException.ThrowIfNull(amount);

        var item = new MealItem {
            Id = MealItemId.New(),
            MealId = mealId,
            ProductId = productId,
            RecipeId = null,
            Amount = amount.Value,
            Origin = MealItemOrigin.Manual,
        };
        item.SetCreated();
        return item;
    }

    internal static MealItem CreateWithRecipe(MealId mealId, RecipeId recipeId, RecipeServingQuantity servings) {
        EnsureMealId(mealId);
        EnsureRecipeId(recipeId);
        ArgumentNullException.ThrowIfNull(servings);

        var item = new MealItem {
            Id = MealItemId.New(),
            MealId = mealId,
            ProductId = null,
            RecipeId = recipeId,
            Amount = servings.Value,
            Origin = MealItemOrigin.Manual,
        };
        item.SetCreated();
        return item;
    }

    // Transient precondition for a new line. Saved meals use their own immutable nutrition snapshot.
    private string? _expectedRecipeRevision;
    public string? GetExpectedRecipeRevision() => _expectedRecipeRevision;

    public void ExpectRecipeServing(string? revision) {
        if (!RecipeId.HasValue || HasNutritionSnapshot) {
            throw new InvalidOperationException("Only a new recipe line accepts a serving expectation.");
        }
        _expectedRecipeRevision = revision;
    }

    public void ExpectProductMeasurement(int revision, string? unit) {
        if (!ProductId.HasValue || HasNutritionSnapshot) {
            throw new InvalidOperationException("Only a new product line accepts a measurement expectation.");
        }
        SnapshotProductRevision = revision;
        SnapshotUnit = unit;
    }

    public void ApplyProductSnapshot(
        string name,
        string? imageUrl,
        MeasurementUnit unit,
        double baseAmount,
        double caloriesPerBase,
        double proteinsPerBase,
        double fatsPerBase,
        double carbsPerBase,
        double fiberPerBase,
        double alcoholPerBase,
        ProductNutrient unknownNutrients = ProductNutrient.None,
        int measurementRevision = 0) {
        ApplySnapshot(
            name,
            imageUrl,
            unit.ToString(),
            baseAmount,
            caloriesPerBase,
            proteinsPerBase,
            fatsPerBase,
            carbsPerBase,
            fiberPerBase,
            alcoholPerBase);
        SnapshotUnknownNutrients = unknownNutrients;
        SnapshotProductRevision = measurementRevision;
        SnapshotRecipeGramsPerServing = null;
    }

    public void ApplyRecipeSnapshot(
        string name,
        string? imageUrl,
        int servings,
        double? totalCalories,
        double? totalProteins,
        double? totalFats,
        double? totalCarbs,
        double? totalFiber,
        double? totalAlcohol,
        ProductNutrient unknownNutrients = ProductNutrient.None,
        double? totalGrams = null) {
        if (servings <= 0) {
            throw new ArgumentOutOfRangeException(nameof(servings), "Servings must be positive.");
        }
        double? gramsPerServing = totalGrams / servings;
        if (gramsPerServing is { } grams && (!double.IsFinite(grams) || grams <= 0)) {
            throw new ArgumentOutOfRangeException(nameof(totalGrams), "Serving weight must be finite and positive.");
        }

        ApplySnapshot(
            name,
            imageUrl,
            "serving",
            1,
            (totalCalories ?? 0) / servings,
            (totalProteins ?? 0) / servings,
            (totalFats ?? 0) / servings,
            (totalCarbs ?? 0) / servings,
            (totalFiber ?? 0) / servings,
            (totalAlcohol ?? 0) / servings);
        SnapshotRecipeGramsPerServing = gramsPerServing;
        SnapshotUnknownNutrients = unknownNutrients |
            (totalCalories.HasValue ? ProductNutrient.None : ProductNutrient.Calories) |
            (totalProteins.HasValue ? ProductNutrient.None : ProductNutrient.Proteins) |
            (totalFats.HasValue ? ProductNutrient.None : ProductNutrient.Fats) |
            (totalCarbs.HasValue ? ProductNutrient.None : ProductNutrient.Carbs) |
            (totalFiber.HasValue ? ProductNutrient.None : ProductNutrient.Fiber) |
            (totalAlcohol.HasValue ? ProductNutrient.None : ProductNutrient.Alcohol);
    }

    public (double? Calories, double? Proteins, double? Fats, double? Carbs) GetRecipeServingNutrition() {
        if (!RecipeId.HasValue || !HasNutritionSnapshot) {
            return default;
        }

        double basis = SnapshotBaseAmount is > 0 ? SnapshotBaseAmount.Value : 1;
        double? Known(ProductNutrient nutrient, double? value) =>
            (SnapshotUnknownNutrients & nutrient) == ProductNutrient.None ? value / basis : null;
        return (Known(ProductNutrient.Calories, SnapshotCaloriesPerBase),
            Known(ProductNutrient.Proteins, SnapshotProteinsPerBase),
            Known(ProductNutrient.Fats, SnapshotFatsPerBase),
            Known(ProductNutrient.Carbs, SnapshotCarbsPerBase));
    }

    public void UpdateProductQuantity(ProductUnitQuantity amount) => ApplyProductQuantity(amount, exact: false);

    internal void ApplyProductQuantity(ProductUnitQuantity amount, bool exact) {
        ArgumentNullException.ThrowIfNull(amount);
        if (!ProductId.HasValue || RecipeId.HasValue) {
            throw new InvalidOperationException("Product quantity can be applied only to a product meal item.");
        }
        ApplyAmount(amount.Value, exact);
    }

    public void UpdateRecipeServings(RecipeServingQuantity servings) {
        ArgumentNullException.ThrowIfNull(servings);
        if (!RecipeId.HasValue || ProductId.HasValue) {
            throw new InvalidOperationException("Recipe servings can be applied only to a recipe meal item.");
        }
        ApplyAmount(servings.Value);
    }

    private void ApplyAmount(double normalizedAmount, bool exact = false) {
        if (Math.Abs(Amount - normalizedAmount) <= (exact ? 0 : ComparisonEpsilon)) {
            return;
        }

        Amount = normalizedAmount;
        SetModified();
    }

    public void ApplySource(MealAiItemId? sourceAiItemId, MealItemOrigin origin) {
        MealItemOrigin normalizedOrigin = NormalizeOrigin(origin);
        MealAiItemId? normalizedSourceAiItemId = NormalizeSourceAiItemId(sourceAiItemId);
        if (normalizedSourceAiItemId.HasValue && normalizedOrigin == MealItemOrigin.Manual) {
            throw new ArgumentException("AI source item cannot be attached to a manual meal item.", nameof(origin));
        }

        if (SourceAiItemId == normalizedSourceAiItemId && Origin == normalizedOrigin) {
            return;
        }

        SourceAiItemId = normalizedSourceAiItemId;
        Origin = normalizedOrigin;
        SetModified();
    }

    public void CopySourceAndSnapshotFrom(MealItem source) {
        ArgumentNullException.ThrowIfNull(source);

        SourceAiItemId = source.SourceAiItemId;
        Origin = source.Origin;
        SnapshotProductRevision = source.SnapshotProductRevision;
        SnapshotUnknownNutrients = source.SnapshotUnknownNutrients;
        SnapshotName = source.SnapshotName;
        SnapshotImageUrl = source.SnapshotImageUrl;
        SnapshotUnit = source.SnapshotUnit;
        SnapshotBaseAmount = source.SnapshotBaseAmount;
        SnapshotRecipeGramsPerServing = source.SnapshotRecipeGramsPerServing;
        SnapshotCaloriesPerBase = source.SnapshotCaloriesPerBase;
        SnapshotProteinsPerBase = source.SnapshotProteinsPerBase;
        SnapshotFatsPerBase = source.SnapshotFatsPerBase;
        SnapshotCarbsPerBase = source.SnapshotCarbsPerBase;
        SnapshotFiberPerBase = source.SnapshotFiberPerBase;
        SnapshotAlcoholPerBase = source.SnapshotAlcoholPerBase;
        SetModified();
    }

    public bool HasNutritionSnapshot =>
        SnapshotBaseAmount.HasValue
        && SnapshotCaloriesPerBase.HasValue
        && SnapshotProteinsPerBase.HasValue
        && SnapshotFatsPerBase.HasValue
        && SnapshotCarbsPerBase.HasValue
        && SnapshotFiberPerBase.HasValue
        && SnapshotAlcoholPerBase.HasValue;

    private void ApplySnapshot(
        string name,
        string? imageUrl,
        string unit,
        double baseAmount,
        double caloriesPerBase,
        double proteinsPerBase,
        double fatsPerBase,
        double carbsPerBase,
        double fiberPerBase,
        double alcoholPerBase) {
        string? normalizedName = NormalizeOptionalText(name, SnapshotNameMaxLength, nameof(name));
        string? normalizedImageUrl = NormalizeOptionalText(imageUrl, SnapshotImageUrlMaxLength, nameof(imageUrl));
        string? normalizedUnit = NormalizeOptionalText(unit, SnapshotUnitMaxLength, nameof(unit));
        double normalizedBaseAmount = ValidateAmount(baseAmount, nameof(baseAmount));
        double normalizedCalories = ValidateNonNegative(caloriesPerBase, nameof(caloriesPerBase));
        double normalizedProteins = ValidateNonNegative(proteinsPerBase, nameof(proteinsPerBase));
        double normalizedFats = ValidateNonNegative(fatsPerBase, nameof(fatsPerBase));
        double normalizedCarbs = ValidateNonNegative(carbsPerBase, nameof(carbsPerBase));
        double normalizedFiber = ValidateNonNegative(fiberPerBase, nameof(fiberPerBase));
        double normalizedAlcohol = ValidateNonNegative(alcoholPerBase, nameof(alcoholPerBase));

        SnapshotName = normalizedName;
        SnapshotImageUrl = normalizedImageUrl;
        SnapshotUnit = normalizedUnit;
        SnapshotBaseAmount = normalizedBaseAmount;
        SnapshotCaloriesPerBase = normalizedCalories;
        SnapshotProteinsPerBase = normalizedProteins;
        SnapshotFatsPerBase = normalizedFats;
        SnapshotCarbsPerBase = normalizedCarbs;
        SnapshotFiberPerBase = normalizedFiber;
        SnapshotAlcoholPerBase = normalizedAlcohol;
        SetModified();
    }

    private static double ValidateAmount(double amount, string paramName) {
        if (double.IsNaN(amount) || double.IsInfinity(amount)) {
            throw new ArgumentOutOfRangeException(paramName, "Amount must be a finite number.");
        }

        if (amount is <= 0 or > MaxAmount) {
            throw new ArgumentOutOfRangeException(paramName, string.Create(CultureInfo.InvariantCulture, $"Amount must be in range (0, {MaxAmount}]."));
        }

        return amount;
    }

    private static MealItemOrigin NormalizeOrigin(MealItemOrigin origin) {
        return Enum.IsDefined(origin)
            ? origin
            : throw new ArgumentOutOfRangeException(nameof(origin), "Unknown meal item origin.");
    }

    private static MealAiItemId? NormalizeSourceAiItemId(MealAiItemId? sourceAiItemId) {
        return sourceAiItemId == MealAiItemId.Empty
            ? throw new ArgumentException("Source AI item id must not be empty.", nameof(sourceAiItemId))
            : sourceAiItemId;
    }

    private static double ValidateNonNegative(double value, string paramName) {
        if (double.IsNaN(value) || double.IsInfinity(value)) {
            throw new ArgumentOutOfRangeException(paramName, "Value must be a finite number.");
        }

        return value < 0
            ? throw new ArgumentOutOfRangeException(paramName, "Value must be non-negative.")
            : value;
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

    private static void EnsureMealId(MealId mealId) {
        if (mealId == MealId.Empty) {
            throw new ArgumentException("MealId is required.", nameof(mealId));
        }
    }

    private static void EnsureProductId(ProductId productId) {
        if (productId == ProductIdType.Empty) {
            throw new ArgumentException("ProductId is required.", nameof(productId));
        }
    }

    private static void EnsureRecipeId(RecipeId recipeId) {
        if (recipeId == RecipeIdType.Empty) {
            throw new ArgumentException("RecipeId is required.", nameof(recipeId));
        }
    }

    public bool IsProduct => ProductId.HasValue;

    public bool IsRecipe => RecipeId.HasValue;
}
