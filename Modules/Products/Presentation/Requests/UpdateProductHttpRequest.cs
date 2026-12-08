namespace FoodDiary.Modules.Products.Presentation.Requests;

public sealed record UpdateProductHttpRequest(
    string? Barcode,
    bool ClearBarcode,
    string? Name,
    string? Brand,
    bool ClearBrand,
    string? ProductType,
    string? Category,
    bool ClearCategory,
    string? Description,
    bool ClearDescription,
    string? Comment,
    bool ClearComment,
    string? ImageUrl,
    bool ClearImageUrl,
    Guid? ImageAssetId,
    bool ClearImageAssetId,
    string? BaseUnit,
    double? BaseAmount,
    double? DefaultPortionAmount,
    double? CaloriesPerBase,
    double? ProteinsPerBase,
    double? FatsPerBase,
    double? CarbsPerBase,
    double? FiberPerBase,
    double? AlcoholPerBase,
    string? Visibility) {
    public IReadOnlyList<string>? UnknownNutrients { get; init; }
    public IReadOnlyList<Guid>? ImageAssetIds { get; init; }
    public string? ExpectedRevision { get; init; }
}
