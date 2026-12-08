using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Products.Application.Models;

namespace FoodDiary.Modules.Products.Application.Commands.UpdateProduct;

public record UpdateProductCommand(
    Guid? UserId,
    Guid ProductId,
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
    string? Visibility) : ICommand<Result<ProductModel>>, IUserRequest {
    public IReadOnlyList<string>? UnknownNutrients { get; init; }
    public IReadOnlyList<Guid>? ImageAssetIds { get; init; }
    public string? ExpectedRevision { get; init; }
}
