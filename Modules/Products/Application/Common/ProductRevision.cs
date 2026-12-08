using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using FoodDiary.Modules.Products.Application.Models;

namespace FoodDiary.Modules.Products.Application.Common;

internal static class ProductRevision {
    private static readonly JsonSerializerOptions SerializationOptions = new() {
        NumberHandling = JsonNumberHandling.AllowNamedFloatingPointLiterals,
    };

    public static ProductModel WithRevision(this ProductModel product) =>
        product.IsOwnedByCurrentUser ? product with { Revision = Compute(product) } : product;

    private static string Compute(ProductModel product) {
        IReadOnlyList<ProductImageModel> images = product.Images.Count == 0 && product.ImageUrl is { } coverUrl
            ? [new ProductImageModel(product.ImageAssetId, coverUrl)]
            : product.Images;
        var editableSnapshot = new {
            product.Id,
            product.Barcode,
            product.Name,
            product.Brand,
            product.ProductType,
            product.Category,
            product.Description,
            product.Comment,
            product.ImageUrl,
            product.ImageAssetId,
            Images = images,
            product.BaseUnit,
            product.BaseAmount,
            product.DefaultPortionAmount,
            product.CaloriesPerBase,
            product.ProteinsPerBase,
            product.FatsPerBase,
            product.CarbsPerBase,
            product.FiberPerBase,
            product.AlcoholPerBase,
            product.Visibility,
            product.UsdaFdcId,
        };
        return Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(editableSnapshot, SerializationOptions)));
    }
}
