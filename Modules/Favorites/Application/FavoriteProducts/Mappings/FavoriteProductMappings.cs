using FoodDiary.Modules.Products.FoodQuality.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteProducts.Models;
using FoodDiary.Modules.Favorites.Contracts.FavoriteProducts.Models;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteProducts;

namespace FoodDiary.Modules.Favorites.Application.FavoriteProducts.Mappings;

public static class FavoriteProductMappings {
    public static FavoriteProductModel ToModel(this FavoriteProduct favorite, FavoriteProductSourceModel product) {
        return new(
            favorite.Id.Value,
            favorite.ProductId.Value,
            favorite.Name,
            favorite.CreatedAtUtc,
            product.Name,
            product.Brand,
            product.Barcode,
            product.IsOwnedByCurrentUser ? product.Comment : null,
            product.ImageUrl,
            product.CaloriesPerBase,
            product.ProteinsPerBase,
            product.FatsPerBase,
            product.CarbsPerBase,
            product.FiberPerBase,
            product.AlcoholPerBase,
            product.QualityScore,
            product.QualityGrade,
            product.IsOwnedByCurrentUser,
            product.BaseUnit.ToString(),
            favorite.PreferredPortionAmount ?? product.DefaultPortionAmount,
            product.DefaultPortionAmount) {
                HasPreferredPortion = favorite.PreferredPortionAmount.HasValue,
                MeasurementRevision = product.MeasurementRevision,
                BaseAmount = product.BaseAmount,
                UnknownNutrients = product.UnknownNutrients,
                ImageUrls = product.ImageUrls,
                UsdaEnglishName = product.UsdaEnglishName,
            };
    }

    public static FavoriteProductModel ToModel(this FavoriteProductReadModel favorite) {
        var quality = FoodQualityScore.Calculate(
            favorite.CaloriesPerBase,
            favorite.ProteinsPerBase,
            favorite.FatsPerBase,
            favorite.CarbsPerBase,
            favorite.FiberPerBase,
            favorite.AlcoholPerBase,
            favorite.ProductType);
        bool isOwnedByCurrentUser = favorite.ProductUserId == favorite.UserId;

        return new(
            favorite.Id,
            favorite.ProductId,
            favorite.Name,
            favorite.CreatedAtUtc,
            favorite.ProductName,
            favorite.Brand,
            favorite.Barcode,
            isOwnedByCurrentUser ? favorite.Comment : null,
            favorite.ImageUrl,
            favorite.CaloriesPerBase,
            favorite.ProteinsPerBase,
            favorite.FatsPerBase,
            favorite.CarbsPerBase,
            favorite.FiberPerBase,
            favorite.AlcoholPerBase,
            quality.Score,
            quality.Grade.ToString().ToLowerInvariant(),
            isOwnedByCurrentUser,
            favorite.BaseUnit.ToString(),
            favorite.PreferredPortionAmount ?? favorite.DefaultPortionAmount,
            favorite.DefaultPortionAmount) {
                HasPreferredPortion = favorite.PreferredPortionAmount.HasValue,
                MeasurementRevision = favorite.MeasurementRevision,
                BaseAmount = favorite.BaseAmount,
                UnknownNutrients = ProductNutrientFields.Format(favorite.UnknownNutrients),
                ImageUrls = favorite.ImageUrls,
                UsdaEnglishName = favorite.UsdaEnglishName,
            };
    }
}
