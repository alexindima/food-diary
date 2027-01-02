namespace FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Models;

public sealed record FavoriteProductModel(
    Guid Id,
    Guid ProductId,
    string? Name,
    DateTime CreatedAtUtc,
    string ProductName,
    string? Brand,
    string? Barcode,
    string? Comment,
    string? ImageUrl,
    double CaloriesPerBase,
    double ProteinsPerBase,
    double FatsPerBase,
    double CarbsPerBase,
    double FiberPerBase,
    double AlcoholPerBase,
    int QualityScore,
    string QualityGrade,
    bool IsOwnedByCurrentUser,
    string BaseUnit,
    double PreferredPortionAmount,
    double DefaultPortionAmount) {
    public bool HasPreferredPortion { get; init; } = true;
    public int MeasurementRevision { get; init; }
    public double BaseAmount { get; init; }
    public IReadOnlyList<string>? UnknownNutrients { get; init; }
    public IReadOnlyList<string> ImageUrls { get; init; } = [];
    public string? UsdaEnglishName { get; init; }
}
