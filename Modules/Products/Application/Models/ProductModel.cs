using System.Diagnostics.CodeAnalysis;

namespace FoodDiary.Modules.Products.Application.Models;

[ExcludeFromCodeCoverage]
public sealed record ProductModel(
    Guid Id,
    string? Barcode,
    string Name,
    string? Brand,
    string ProductType,
    string? Category,
    string? Description,
    string? Comment,
    string? ImageUrl,
    Guid? ImageAssetId,
    string BaseUnit,
    double BaseAmount,
    double DefaultPortionAmount,
    double CaloriesPerBase,
    double ProteinsPerBase,
    double FatsPerBase,
    double CarbsPerBase,
    double FiberPerBase,
    double AlcoholPerBase,
    int UsageCount,
    string Visibility,
    DateTime CreatedAt,
    bool IsOwnedByCurrentUser,
    int QualityScore,
    string QualityGrade,
    int? UsdaFdcId,
    bool IsFavorite,
    Guid? FavoriteProductId) {
    public int MeasurementRevision { get; init; }
    public double? LastPortionAmount { get; init; }
    public double? PreferredPortionAmount { get; init; }
    public IReadOnlyList<ProductImageModel> Images { get; init; } = [];
    public string? UsdaEnglishName { get; init; }
    public IReadOnlyList<string>? UnknownNutrients { get; init; }
    public string? Revision { get; init; }
}
