using FoodDiary.Modules.Products.FoodQuality.ValueObjects;
using FoodDiary.Modules.Products.Domain.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using System.Globalization;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Products.Domain.Entities;

public sealed class Product : AggregateRoot<ProductId> {
    private const double ComparisonEpsilon = 0.000001d;
    public const double MaxWeightOrVolumeDefaultPortionAmount = 10000d;
    public const double MaxPieceDefaultPortionAmount = 1000d;
    public const double MaxWeightOrVolumeCaloriesPerBase = 1000d;
    public const double MaxWeightOrVolumeNutrientPerBase = 100d;
    public const double MaxPieceCaloriesPerBase = 5000d;
    public const double MaxPieceNutrientPerBase = 1000d;
    public const int NameMaxLength = 256;
    public const int UsdaEnglishNameMaxLength = 512;
    public const int BarcodeMaxLength = 128;
    public const int BrandMaxLength = 128;
    public const int CategoryMaxLength = 128;
    public const int DescriptionMaxLength = 2048;
    public const int CommentMaxLength = 2048;
    public const int ImageUrlMaxLength = 2048;

    private readonly List<ProductImage> _images = [];
    public IReadOnlyCollection<ProductImage> Images => _images.AsReadOnly();
    public void ReplaceImages(IReadOnlyList<ProductImage> images, string? externalCoverUrl = null) {
        if (images.Count > 5 || images.Select(image => image.ImageAssetId).Distinct().Count() != images.Count) {
            throw new ArgumentException("A product can have up to five distinct images.", nameof(images));
        }
        string? cover = images.Count > 0 ? images[0].ImageUrl :
            NormalizeOptionalText(externalCoverUrl, ImageUrlMaxLength, nameof(externalCoverUrl));
        // Check before detaching the old gallery. An echoed managed URL cannot outlive its asset.
        if (images.Count == 0 && cover is not null &&
            ((ImageAssetId.HasValue && string.Equals(cover, ImageUrl, StringComparison.Ordinal)) ||
             _images.Any(image => string.Equals(cover, image.ImageUrl, StringComparison.Ordinal)))) {
            cover = null;
        }
        _images.RemoveAll(image => !images.Any(next => next.ImageAssetId == image.ImageAssetId));
        for (int index = 0; index < images.Count; index++) {
            ProductImage? existing = _images.Find(image => image.ImageAssetId == images[index].ImageAssetId);
            if (existing is null) { _images.Add(new ProductImage(images[index].ImageAssetId, images[index].ImageUrl, index)); } else { existing.SetPosition(index); }
        }
        ImageAssetId = images.Count > 0 ? images[0].ImageAssetId : null;
        ImageUrl = cover;
        SetModified();
    }

    public string? Barcode { get; private set; }
    public string Name { get; private set; } = string.Empty;
    public string? Brand { get; private set; }
    public string? Category { get; private set; }
    public string? Description { get; private set; }
    public string? Comment { get; private set; }
    public string? ImageUrl { get; private set; }
    public ImageAssetId? ImageAssetId { get; private set; }
    public ProductType ProductType { get; private set; } = ProductType.Unknown;
    public int MeasurementRevision { get; private set; }
    public MeasurementUnit BaseUnit { get; private set; }
    public double BaseAmount { get; private set; }
    public double DefaultPortionAmount { get; private set; }
    public ProductNutrient UnknownNutrients { get; private set; }
    public double CaloriesPerBase { get; private set; }
    public double ProteinsPerBase { get; private set; }
    public double FatsPerBase { get; private set; }
    public double CarbsPerBase { get; private set; }
    public double FiberPerBase { get; private set; }
    public double AlcoholPerBase { get; private set; }
    public Visibility Visibility { get; private set; } = Visibility.Public;
    public int? UsdaFdcId { get; private set; }
    public string? UsdaEnglishName { get; private set; }

    public UserId UserId { get; private set; }

    private Product() {
    }

    public static Product CreateWithMeasurements(
        UserId userId, string name, ProductMeasurementBasis basis, ProductDefaultPortion? defaultPortion,
        double caloriesPerBase, double proteinsPerBase, double fatsPerBase, double carbsPerBase,
        double fiberPerBase, double alcoholPerBase, string? barcode = null, string? brand = null,
        ProductType productType = ProductType.Unknown, string? category = null, string? description = null,
        string? comment = null, string? imageUrl = null, ImageAssetId? imageAssetId = null,
        Visibility visibility = Visibility.Public, ProductId? importId = null,
        ProductNutrient unknownNutrients = ProductNutrient.None) {
        EnsureUserId(userId);
        ArgumentNullException.ThrowIfNull(basis);
        if (defaultPortion is not null && defaultPortion.Unit != basis.Unit) {
            throw new ArgumentException("Default portion must use the product measurement unit.", nameof(defaultPortion));
        }
        return Create(userId, name, basis.Unit, basis.Amount, defaultPortion?.Amount,
            caloriesPerBase, proteinsPerBase, fatsPerBase, carbsPerBase, fiberPerBase, alcoholPerBase,
            barcode, brand, productType, category, description, comment, imageUrl, imageAssetId, visibility, importId, unknownNutrients);
    }

    public static Product Create(
        UserId userId,
        string name,
        MeasurementUnit baseUnit,
        double baseAmount,
        double? defaultPortionAmount,
        double caloriesPerBase,
        double proteinsPerBase,
        double fatsPerBase,
        double carbsPerBase,
        double fiberPerBase,
        double alcoholPerBase,
        string? barcode = null,
        string? brand = null,
        ProductType productType = ProductType.Unknown,
        string? category = null,
        string? description = null,
        string? comment = null,
        string? imageUrl = null,
        ImageAssetId? imageAssetId = null,
        Visibility visibility = Visibility.Public, ProductId? importId = null,
        ProductNutrient unknownNutrients = ProductNutrient.None) {
        EnsureUserId(userId);
        DomainGuard.Defined(baseUnit, nameof(baseUnit));
        DomainGuard.Defined(productType, nameof(productType));
        DomainGuard.Defined(visibility, nameof(visibility));
        string normalizedName = NormalizeRequiredName(name);
        double normalizedBaseAmount = NormalizeBaseAmount(baseUnit, baseAmount, nameof(baseAmount));
        double normalizedDefaultPortionAmount = NormalizeDefaultPortionAmount(baseUnit, defaultPortionAmount ?? normalizedBaseAmount, nameof(defaultPortionAmount));
        ProductNutrition nutrition = ProductNutrition.Create(
            caloriesPerBase,
            proteinsPerBase,
            fatsPerBase,
            carbsPerBase,
            fiberPerBase,
            alcoholPerBase).WithoutUnknownValues(unknownNutrients);
        EnsureNutritionWithinLimit(baseUnit, nutrition);
        string? normalizedBarcode = NormalizeOptionalText(barcode, BarcodeMaxLength, nameof(barcode));
        string? normalizedBrand = NormalizeOptionalText(brand, BrandMaxLength, nameof(brand));
        string? normalizedCategory = NormalizeOptionalText(category, CategoryMaxLength, nameof(category));
        string? normalizedDescription = NormalizeOptionalText(description, DescriptionMaxLength, nameof(description));
        string? normalizedComment = NormalizeOptionalText(comment, CommentMaxLength, nameof(comment));
        string? normalizedImageUrl = NormalizeOptionalText(imageUrl, ImageUrlMaxLength, nameof(imageUrl));

        var product = new Product {
            Id = importId ?? ProductId.New(),
            UserId = userId,
            Visibility = visibility,
        };
        product.ApplyIdentityState(new ProductIdentityState(
            normalizedName,
            normalizedBarcode,
            normalizedBrand,
            normalizedCategory,
            productType,
            normalizedDescription,
            normalizedComment));
        product.ApplyMeasurementState(new ProductMeasurementState(
            baseUnit,
            normalizedBaseAmount,
            normalizedDefaultPortionAmount));
        product.ApplyMediaState(new ProductMediaState(
            normalizedImageUrl,
            imageAssetId));
        product.ApplyNutrition(nutrition);
        product.UnknownNutrients = unknownNutrients;
        product.SetCreated();
        return product;
    }

    public void UpdateCoreIdentity(
        string? name = null,
        string? barcode = null,
        bool clearBarcode = false,
        string? brand = null,
        bool clearBrand = false,
        ProductType? productType = null) {
        string? normalizedBarcode = NormalizeOptionalText(barcode, BarcodeMaxLength, nameof(barcode));
        string? normalizedBrand = NormalizeOptionalText(brand, BrandMaxLength, nameof(brand));

        EnsureClearConflict(clearBarcode, normalizedBarcode, nameof(clearBarcode), nameof(barcode));
        EnsureClearConflict(clearBrand, normalizedBrand, nameof(clearBrand), nameof(brand));

        ProductIdentityState state = GetIdentityState();

        if (name is not null) {
            state = state with { Name = NormalizeRequiredName(name) };
        }

        if (clearBarcode) {
            state = state with { Barcode = null };
        } else if (barcode is not null) {
            state = state with { Barcode = normalizedBarcode };
        }

        if (clearBrand) {
            state = state with { Brand = null };
        } else if (brand is not null) {
            state = state with { Brand = normalizedBrand };
        }

        if (productType.HasValue) {
            state = state with { ProductType = DomainGuard.Defined(productType.Value, nameof(productType)) };
        }

        ApplyIdentityStateIfChanged(state);
    }

    public void UpdateDescriptiveIdentity(
        string? category = null,
        bool clearCategory = false,
        string? description = null,
        bool clearDescription = false,
        string? comment = null,
        bool clearComment = false) {
        string? normalizedCategory = NormalizeOptionalText(category, CategoryMaxLength, nameof(category));
        string? normalizedDescription = NormalizeOptionalText(description, DescriptionMaxLength, nameof(description));
        string? normalizedComment = NormalizeOptionalText(comment, CommentMaxLength, nameof(comment));

        EnsureClearConflict(clearCategory, normalizedCategory, nameof(clearCategory), nameof(category));
        EnsureClearConflict(clearDescription, normalizedDescription, nameof(clearDescription), nameof(description));
        EnsureClearConflict(clearComment, normalizedComment, nameof(clearComment), nameof(comment));

        ProductIdentityState state = GetIdentityState();

        if (clearCategory) {
            state = state with { Category = null };
        } else if (category is not null) {
            state = state with { Category = normalizedCategory };
        }

        if (clearDescription) {
            state = state with { Description = null };
        } else if (description is not null) {
            state = state with { Description = normalizedDescription };
        }

        if (clearComment) {
            state = state with { Comment = null };
        } else if (comment is not null) {
            state = state with { Comment = normalizedComment };
        }

        ApplyIdentityStateIfChanged(state);
    }

    public void UpdateCoreIdentityChanges(ProductCoreIdentityChanges changes) {
        ArgumentNullException.ThrowIfNull(changes);
        ArgumentNullException.ThrowIfNull(changes.Barcode, nameof(changes));
        ArgumentNullException.ThrowIfNull(changes.Brand, nameof(changes));
        UpdateCoreIdentity(changes.Name,
            changes.Barcode.IsSet ? changes.Barcode.Value : null, changes.Barcode.IsClear,
            changes.Brand.IsSet ? changes.Brand.Value : null, changes.Brand.IsClear, changes.ProductType);
    }

    public void UpdateDescriptiveIdentityChanges(ProductDescriptiveIdentityChanges changes) {
        ArgumentNullException.ThrowIfNull(changes);
        ArgumentNullException.ThrowIfNull(changes.Category, nameof(changes));
        ArgumentNullException.ThrowIfNull(changes.Description, nameof(changes));
        ArgumentNullException.ThrowIfNull(changes.Comment, nameof(changes));
        UpdateDescriptiveIdentity(
            changes.Category.IsSet ? changes.Category.Value : null, changes.Category.IsClear,
            changes.Description.IsSet ? changes.Description.Value : null, changes.Description.IsClear,
            changes.Comment.IsSet ? changes.Comment.Value : null, changes.Comment.IsClear);
    }

    public void UpdateIdentity(ProductIdentityUpdate update) {
        ValidateIdentityUpdate(update);
        UpdateCoreIdentity(
            update.Name,
            update.Barcode,
            update.ClearBarcode,
            update.Brand,
            update.ClearBrand,
            update.ProductType);
        UpdateDescriptiveIdentity(
            update.Category,
            update.ClearCategory,
            update.Description,
            update.ClearDescription,
            update.Comment,
            update.ClearComment);
    }

    private static void ValidateIdentityUpdate(ProductIdentityUpdate update) {
        string? normalizedBarcode = NormalizeOptionalText(update.Barcode, BarcodeMaxLength, nameof(update.Barcode));
        string? normalizedBrand = NormalizeOptionalText(update.Brand, BrandMaxLength, nameof(update.Brand));
        string? normalizedCategory = NormalizeOptionalText(update.Category, CategoryMaxLength, nameof(update.Category));
        string? normalizedDescription = NormalizeOptionalText(update.Description, DescriptionMaxLength, nameof(update.Description));
        string? normalizedComment = NormalizeOptionalText(update.Comment, CommentMaxLength, nameof(update.Comment));

        EnsureClearConflict(update.ClearBarcode, normalizedBarcode, nameof(update.ClearBarcode), nameof(update.Barcode));
        EnsureClearConflict(update.ClearBrand, normalizedBrand, nameof(update.ClearBrand), nameof(update.Brand));
        EnsureClearConflict(update.ClearCategory, normalizedCategory, nameof(update.ClearCategory), nameof(update.Category));
        EnsureClearConflict(update.ClearDescription, normalizedDescription, nameof(update.ClearDescription), nameof(update.Description));
        EnsureClearConflict(update.ClearComment, normalizedComment, nameof(update.ClearComment), nameof(update.Comment));

        if (update.Name is not null) {
            NormalizeRequiredName(update.Name);
        }
        if (update.ProductType.HasValue) {
            DomainGuard.Defined(update.ProductType.Value, nameof(update.ProductType));
        }
    }

    public void UpdateMeasurement(
        MeasurementUnit? baseUnit = null,
        double? baseAmount = null,
        double? defaultPortionAmount = null) {
        UpdateMeasurementAndNutrition(new ProductMeasurementNutritionUpdate(
            BaseUnit: baseUnit,
            BaseAmount: baseAmount,
            DefaultPortionAmount: defaultPortionAmount));
    }

    public void UpdateNutrition(
        double? caloriesPerBase = null,
        double? proteinsPerBase = null,
        double? fatsPerBase = null,
        double? carbsPerBase = null,
        double? fiberPerBase = null,
        double? alcoholPerBase = null) {
        UpdateMeasurementAndNutrition(new ProductMeasurementNutritionUpdate(
            CaloriesPerBase: caloriesPerBase,
            ProteinsPerBase: proteinsPerBase,
            FatsPerBase: fatsPerBase,
            CarbsPerBase: carbsPerBase,
            FiberPerBase: fiberPerBase,
            AlcoholPerBase: alcoholPerBase));
    }

    public void UpdateMeasurementNutritionChanges(ProductMeasurementNutritionChanges changes) {
        ArgumentNullException.ThrowIfNull(changes);
        MeasurementUnit unit = changes.Basis?.Unit ?? BaseUnit;
        if (changes.DefaultPortion is not null && changes.DefaultPortion.Unit != unit) {
            throw new ArgumentException("Default portion must use the product measurement unit.", nameof(changes));
        }
        UpdateMeasurementAndNutrition(new ProductMeasurementNutritionUpdate(
            BaseUnit: changes.Basis?.Unit, BaseAmount: changes.Basis?.Amount,
            DefaultPortionAmount: changes.DefaultPortion?.Amount,
            CaloriesPerBase: changes.CaloriesPerBase, ProteinsPerBase: changes.ProteinsPerBase,
            FatsPerBase: changes.FatsPerBase, CarbsPerBase: changes.CarbsPerBase,
            FiberPerBase: changes.FiberPerBase, AlcoholPerBase: changes.AlcoholPerBase,
            UnknownNutrients: changes.UnknownNutrients));
    }

    public void UpdateMeasurementAndNutrition(ProductMeasurementNutritionUpdate update) {
        ProductMeasurementState currentMeasurement = GetMeasurementState();
        ProductMeasurementState updatedMeasurement = currentMeasurement;
        MeasurementUnit targetUnit = update.BaseUnit ?? currentMeasurement.BaseUnit;
        DomainGuard.Defined(targetUnit, nameof(update.BaseUnit));
        double targetBaseAmount = currentMeasurement.BaseAmount;

        if (update.BaseAmount.HasValue) {
            targetBaseAmount = NormalizeBaseAmount(targetUnit, update.BaseAmount.Value, nameof(update.BaseAmount));
        } else if (update.BaseUnit.HasValue) {
            targetBaseAmount = GetCanonicalBaseAmount(targetUnit);
        }

        updatedMeasurement = updatedMeasurement with {
            BaseUnit = targetUnit,
            BaseAmount = targetBaseAmount,
        };

        if (update.DefaultPortionAmount.HasValue) {
            double normalizedDefaultPortionAmount = NormalizeDefaultPortionAmount(
                targetUnit,
                update.DefaultPortionAmount.Value,
                nameof(update.DefaultPortionAmount));
            updatedMeasurement = updatedMeasurement with { DefaultPortionAmount = normalizedDefaultPortionAmount };
        }

        ProductNutrient unknownNutrients = update.UnknownNutrients ?? (UnknownNutrients & ~update.SpecifiedNutrients);
        ProductNutrition currentNutrition = GetNutrition();
        ProductNutrition updatedNutrition = currentNutrition.With(
            caloriesPerBase: update.CaloriesPerBase,
            proteinsPerBase: update.ProteinsPerBase,
            fatsPerBase: update.FatsPerBase,
            carbsPerBase: update.CarbsPerBase,
            fiberPerBase: update.FiberPerBase,
            alcoholPerBase: update.AlcoholPerBase).WithoutUnknownValues(unknownNutrients);
        EnsureDefaultPortionAmountWithinLimit(
            targetUnit,
            updatedMeasurement.DefaultPortionAmount,
            nameof(update.DefaultPortionAmount));
        EnsureNutritionWithinLimit(targetUnit, updatedNutrition);

        bool unitChanged = currentMeasurement.BaseUnit != targetUnit;
        if (unitChanged && !update.IsCompleteReplacement) {
            throw new ArgumentException(
                "Changing units requires a new default portion and an explicit value or unknown marker for every nutrient.",
                nameof(update));
        }

        bool measurementChanged =
            unitChanged ||
            !AreClose(currentMeasurement.BaseAmount, updatedMeasurement.BaseAmount) ||
            !AreClose(currentMeasurement.DefaultPortionAmount, updatedMeasurement.DefaultPortionAmount);
        bool nutritionChanged = unitChanged || unknownNutrients != UnknownNutrients || !currentNutrition.IsCloseTo(updatedNutrition, ComparisonEpsilon);

        if (!measurementChanged && !nutritionChanged) {
            return;
        }

        MeasurementRevision = checked(MeasurementRevision + 1);
        if (measurementChanged) {
            ApplyMeasurementState(updatedMeasurement);
        }
        if (nutritionChanged) {
            ApplyNutrition(updatedNutrition);
            UnknownNutrients = unknownNutrients;
        }
        SetModified();
    }

    public void UpdateMediaChanges(ProductMediaChanges changes) {
        ArgumentNullException.ThrowIfNull(changes);
        ArgumentNullException.ThrowIfNull(changes.ImageUrl, nameof(changes));
        ArgumentNullException.ThrowIfNull(changes.ImageAssetId, nameof(changes));
        UpdateMedia(changes.ImageUrl.IsSet ? changes.ImageUrl.Value : null, changes.ImageUrl.IsClear,
            changes.ImageAssetId.IsSet ? changes.ImageAssetId.Value : null, changes.ImageAssetId.IsClear);
    }

    public void UpdateMedia(
        string? imageUrl = null,
        bool clearImageUrl = false,
        ImageAssetId? imageAssetId = null,
        bool clearImageAssetId = false) {
        string? normalizedImageUrl = NormalizeOptionalText(imageUrl, ImageUrlMaxLength, nameof(imageUrl));

        EnsureClearConflict(clearImageUrl, normalizedImageUrl, nameof(clearImageUrl), nameof(imageUrl));
        EnsureClearConflict(clearImageAssetId, imageAssetId, nameof(clearImageAssetId), nameof(imageAssetId));

        ProductMediaState state = GetMediaState();
        bool changed = false;

        if (clearImageUrl) {
            if (state.ImageUrl is not null) {
                state = state with { ImageUrl = null };
                changed = true;
            }
        } else if (imageUrl is not null && !string.Equals(state.ImageUrl, normalizedImageUrl, StringComparison.Ordinal)) {
            state = state with { ImageUrl = normalizedImageUrl };
            changed = true;
        }

        if (clearImageAssetId) {
            if (state.ImageAssetId is not null) {
                state = state with { ImageAssetId = null };
                changed = true;
            }
        } else if (imageAssetId.HasValue && state.ImageAssetId != imageAssetId) {
            state = state with { ImageAssetId = imageAssetId };
            changed = true;
        }

        if (changed) {
            ApplyMediaState(state);
            SetModified();
        }
    }

    public void LinkToUsdaFood(int fdcId) {
        if (fdcId <= 0) {
            throw new ArgumentOutOfRangeException(nameof(fdcId), "USDA FDC ID must be positive.");
        }

        if (UsdaFdcId == fdcId) {
            return;
        }

        UsdaFdcId = fdcId;
        UsdaEnglishName = null;
        SetModified();
    }

    public void SetUsdaEnglishName(string englishName) {
        if (UsdaFdcId is null) {
            throw new InvalidOperationException("A USDA English name requires a USDA link.");
        }

        string normalized = NormalizeOptionalText(englishName, UsdaEnglishNameMaxLength, nameof(englishName))
            ?? throw new ArgumentException("A USDA English name is required.", nameof(englishName));
        if (!string.Equals(UsdaEnglishName, normalized, StringComparison.Ordinal)) {
            UsdaEnglishName = normalized;
            SetModified();
        }
    }

    public void UnlinkUsdaFood() {
        if (UsdaFdcId is null) {
            return;
        }

        UsdaFdcId = null;
        UsdaEnglishName = null;
        SetModified();
    }

    public FoodQualityScore GetQualityScore() {
        return FoodQualityScore.Calculate(
            CaloriesPerBase, ProteinsPerBase, FatsPerBase,
            CarbsPerBase, FiberPerBase, AlcoholPerBase, ProductType);
    }

    public void ChangeVisibility(Visibility visibility) {
        DomainGuard.Defined(visibility, nameof(visibility));
        if (Visibility == visibility) {
            return;
        }

        Visibility = visibility;

        SetModified();
    }

    private static string NormalizeRequiredName(string value) {
        if (string.IsNullOrWhiteSpace(value)) {
            throw new ArgumentException("Product name is required.", nameof(value));
        }

        string normalized = value.Trim();
        return normalized.Length > NameMaxLength
            ? throw new ArgumentOutOfRangeException(nameof(value), $"Product name must be at most {NameMaxLength} characters.")
            : normalized;
    }

    private static double RequirePositive(double value, string paramName) {
        return DomainGuard.PositiveFinite(value, paramName);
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

    internal static double NormalizeBaseAmount(MeasurementUnit unit, double value, string paramName) {
        RequirePositive(value, paramName);
        double canonicalAmount = GetCanonicalBaseAmount(unit);
        return !AreClose(value, canonicalAmount)
            ? throw new ArgumentOutOfRangeException(paramName, string.Create(CultureInfo.InvariantCulture, $"Base amount for {unit} must be {canonicalAmount}."))
            : canonicalAmount;
    }

    public static double GetMaxDefaultPortionAmount(MeasurementUnit unit) {
        DomainGuard.Defined(unit, nameof(unit));
        return unit == MeasurementUnit.Pcs ? MaxPieceDefaultPortionAmount : MaxWeightOrVolumeDefaultPortionAmount;
    }

    public static double GetMaxCaloriesPerBase(MeasurementUnit unit) {
        DomainGuard.Defined(unit, nameof(unit));
        return unit == MeasurementUnit.Pcs ? MaxPieceCaloriesPerBase : MaxWeightOrVolumeCaloriesPerBase;
    }

    public static double GetMaxNutrientPerBase(MeasurementUnit unit) {
        DomainGuard.Defined(unit, nameof(unit));
        return unit == MeasurementUnit.Pcs ? MaxPieceNutrientPerBase : MaxWeightOrVolumeNutrientPerBase;
    }

    public static bool IsCanonicalBaseAmount(MeasurementUnit unit, double value) {
        return Enum.IsDefined(typeof(MeasurementUnit), unit) &&
               double.IsFinite(value) &&
               value > 0 &&
               AreClose(value, GetCanonicalBaseAmount(unit));
    }

    internal static double NormalizeDefaultPortionAmount(MeasurementUnit unit, double value, string paramName) {
        RequirePositive(value, paramName);
        EnsureDefaultPortionAmountWithinLimit(unit, value, paramName);
        return value;
    }

    private static void EnsureDefaultPortionAmountWithinLimit(MeasurementUnit unit, double value, string paramName) {
        double maxAmount = GetMaxDefaultPortionAmount(unit);
        if (value > maxAmount) {
            throw new ArgumentOutOfRangeException(
                paramName,
                string.Create(CultureInfo.InvariantCulture, $"Default portion amount for {unit} must be at most {maxAmount}."));
        }
    }

    private static void EnsureNutritionWithinLimit(MeasurementUnit unit, ProductNutrition nutrition) {
        EnsureNutritionValueWithinLimit(nutrition.CaloriesPerBase, GetMaxCaloriesPerBase(unit), nameof(nutrition.CaloriesPerBase));

        double maxNutrient = GetMaxNutrientPerBase(unit);
        EnsureNutritionValueWithinLimit(nutrition.ProteinsPerBase, maxNutrient, nameof(nutrition.ProteinsPerBase));
        EnsureNutritionValueWithinLimit(nutrition.FatsPerBase, maxNutrient, nameof(nutrition.FatsPerBase));
        EnsureNutritionValueWithinLimit(nutrition.CarbsPerBase, maxNutrient, nameof(nutrition.CarbsPerBase));
        EnsureNutritionValueWithinLimit(nutrition.FiberPerBase, maxNutrient, nameof(nutrition.FiberPerBase));
        EnsureNutritionValueWithinLimit(nutrition.AlcoholPerBase, maxNutrient, nameof(nutrition.AlcoholPerBase));
    }

    private static void EnsureNutritionValueWithinLimit(double value, double maxValue, string paramName) {
        if (value > maxValue) {
            throw new ArgumentOutOfRangeException(
                paramName,
                string.Create(CultureInfo.InvariantCulture, $"Nutrition value must be at most {maxValue}."));
        }
    }

    internal static double GetCanonicalBaseAmount(MeasurementUnit unit) {
        return unit == MeasurementUnit.Pcs ? 1d : 100d;
    }

    private static bool AreClose(double left, double right) {
        return Math.Abs(left - right) <= ComparisonEpsilon;
    }

    private ProductNutrition GetNutrition() {
        return ProductNutrition.Create(
            CaloriesPerBase,
            ProteinsPerBase,
            FatsPerBase,
            CarbsPerBase,
            FiberPerBase,
            AlcoholPerBase);
    }

    private ProductMeasurementState GetMeasurementState() {
        return new ProductMeasurementState(
            BaseUnit,
            BaseAmount,
            DefaultPortionAmount);
    }

    private void ApplyMeasurementState(ProductMeasurementState state) {
        BaseUnit = state.BaseUnit;
        BaseAmount = state.BaseAmount;
        DefaultPortionAmount = state.DefaultPortionAmount;
    }

    private ProductMediaState GetMediaState() {
        return new ProductMediaState(
            ImageUrl,
            ImageAssetId);
    }

    private void ApplyMediaState(ProductMediaState state) {
        ImageUrl = state.ImageUrl;
        ImageAssetId = state.ImageAssetId;
    }

    private ProductIdentityState GetIdentityState() {
        return new ProductIdentityState(
            Name,
            Barcode,
            Brand,
            Category,
            ProductType,
            Description,
            Comment);
    }

    private void ApplyIdentityStateIfChanged(ProductIdentityState updatedState) {
        if (GetIdentityState() == updatedState) {
            return;
        }

        ApplyIdentityState(updatedState);
        SetModified();
    }

    private void ApplyIdentityState(ProductIdentityState state) {
        Name = state.Name;
        Barcode = state.Barcode;
        Brand = state.Brand;
        Category = state.Category;
        ProductType = state.ProductType;
        Description = state.Description;
        Comment = state.Comment;
    }

    private void ApplyNutrition(ProductNutrition nutrition) {
        CaloriesPerBase = nutrition.CaloriesPerBase;
        ProteinsPerBase = nutrition.ProteinsPerBase;
        FatsPerBase = nutrition.FatsPerBase;
        CarbsPerBase = nutrition.CarbsPerBase;
        FiberPerBase = nutrition.FiberPerBase;
        AlcoholPerBase = nutrition.AlcoholPerBase;
    }

    private static void EnsureUserId(UserId userId) {
        if (userId == UserId.Empty) {
            throw new ArgumentException("UserId is required.", nameof(userId));
        }
    }

    private static void EnsureClearConflict<T>(bool clear, T? value, string clearParamName, string valueParamName)
        where T : class {
        if (clear && value is not null) {
            throw new ArgumentException($"{clearParamName} cannot be true when {valueParamName} is provided.", clearParamName);
        }
    }

    private static void EnsureClearConflict<T>(bool clear, T? value, string clearParamName, string valueParamName)
        where T : struct {
        if (clear && value.HasValue) {
            throw new ArgumentException($"{clearParamName} cannot be true when {valueParamName} is provided.", clearParamName);
        }
    }
}
