using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Favorites.Domain.ValueObjects;

namespace FoodDiary.Modules.Favorites.Domain.Entities.FavoriteProducts;

public sealed class FavoriteProduct : Entity<FavoriteProductId> {
    private const int NameMaxLength = 2048;
    public UserId UserId { get; private set; }
    public ProductId ProductId { get; private set; }
    public string? Name { get; private set; }
    public double? PreferredPortionAmount { get; private set; }
    public int? PreferredMeasurementRevision { get; private set; }
    public DateTime CreatedAtUtc { get; private set; }

    private FavoriteProduct() {
    }

    public static FavoriteProduct CreateWithPreferredQuantity(
        UserId userId, ProductId productId, string? name = null,
        PreferredProductQuantity? quantity = null, int? measurementRevision = null) {
        FavoriteProduct favorite = Create(userId, productId, name, quantity?.Value);
        favorite.PreferredMeasurementRevision = quantity is null ? null : measurementRevision;
        return favorite;
    }

    public void UpdatePreferredQuantity(PreferredProductQuantity? quantity, int? measurementRevision = null) {
        int? revision = quantity is null ? null : measurementRevision;
        if (Nullable.Equals(PreferredPortionAmount, quantity?.Value) && PreferredMeasurementRevision == revision) {
            return;
        }

        PreferredPortionAmount = quantity?.Value;
        PreferredMeasurementRevision = revision;
        SetModified();
    }

    public static FavoriteProduct Create(UserId userId, ProductId productId, string? name = null, double? preferredPortionAmount = null) {
        if (userId == UserId.Empty) {
            throw new ArgumentException("UserId cannot be empty.", nameof(userId));
        }

        if (productId == ProductId.Empty) {
            throw new ArgumentException("ProductId cannot be empty.", nameof(productId));
        }

        var favorite = new FavoriteProduct {
            Id = FavoriteProductId.New(),
            UserId = userId,
            ProductId = productId,
            Name = NormalizeOptionalText(name),
            PreferredPortionAmount = preferredPortionAmount is { } amount ? PreferredProductQuantity.FromAmount(amount).Value : null,
            CreatedAtUtc = DomainTime.UtcNow,
        };

        favorite.SetCreated();
        return favorite;
    }

    public void UpdateName(string? name) {
        string? normalized = NormalizeOptionalText(name);
        if (string.Equals(Name, normalized, StringComparison.Ordinal)) {
            return;
        }

        Name = normalized;
        SetModified();
    }

    public void UpdatePreferredPortionAmount(double? preferredPortionAmount) =>
        UpdatePreferredQuantity(preferredPortionAmount is { } amount ? PreferredProductQuantity.FromAmount(amount) : null);

    private static string? NormalizeOptionalText(string? value) {
        if (string.IsNullOrWhiteSpace(value)) {
            return null;
        }

        string trimmed = value.Trim();
        return trimmed.Length > NameMaxLength
            ? throw new ArgumentOutOfRangeException(nameof(value), "Name exceeds the maximum length.")
            : trimmed;
    }
}
