namespace FoodDiary.Modules.Products.Presentation.Requests;

public sealed record CreateProductHttpRequest(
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
    string Visibility
) {
    public IReadOnlyList<string>? UnknownNutrients { get; init; }
    public IReadOnlyList<Guid>? ImageAssetIds { get; init; }
}
