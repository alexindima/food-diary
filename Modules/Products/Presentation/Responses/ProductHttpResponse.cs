namespace FoodDiary.Modules.Products.Presentation.Responses;

public sealed record ProductHttpResponse(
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
    bool IsFavorite,
    Guid? FavoriteProductId) {
    public int MeasurementRevision { get; init; }
    public double? LastPortionAmount { get; init; }
    public double? PreferredPortionAmount { get; init; }
    public int? UsdaFdcId { get; init; }
    public IReadOnlyList<string>? UnknownNutrients { get; init; }
    public string? Revision { get; init; }
    public IReadOnlyList<ProductImageHttpResponse> Images { get; init; } = [];
}
