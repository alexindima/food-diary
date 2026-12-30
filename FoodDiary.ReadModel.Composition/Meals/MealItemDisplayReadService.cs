using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Products.FoodQuality.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Meals;

public sealed class MealItemDisplayReadService(ICompositionReadContext context) : IMealItemDisplayReadService {
    public async Task<IReadOnlyList<MealItemDisplayReadModel>> GetByMealIdsAsync(
        UserId userId,
        IReadOnlyCollection<MealId> mealIds,
        CancellationToken cancellationToken = default) {
        if (mealIds.Count == 0) { return []; }
        List<MealItemDisplayProjection> items = await context.MealItems
            .AsNoTracking()
            .Where(item => item.Meal.UserId == userId && mealIds.Contains(item.MealId))
            .Select(item => new MealItemDisplayProjection(
                item.MealId,
                item.Id.Value,
                item.MealId.Value,
                item.Amount,
                item.ProductId.HasValue ? item.ProductId.Value.Value : null,
                item.SnapshotName,
                item.SnapshotImageUrl,
                item.SnapshotUnit,
                item.SnapshotBaseAmount,
                item.SnapshotRecipeGramsPerServing,
                item.SnapshotCaloriesPerBase,
                item.SnapshotProteinsPerBase,
                item.SnapshotFatsPerBase,
                item.SnapshotCarbsPerBase,
                item.SnapshotFiberPerBase,
                item.SnapshotAlcoholPerBase,
                item.SnapshotProductRevision,
                item.SnapshotUnknownNutrients,
                context.Products.AsNoTracking().Where(product => product.Id == item.ProductId && (product.UserId == userId || product.Visibility == Visibility.Public)).Select(product => product.Name).SingleOrDefault(),
                context.Products.AsNoTracking().Where(product => product.Id == item.ProductId && (product.UserId == userId || product.Visibility == Visibility.Public)).Select(product => product.ImageUrl).SingleOrDefault(),
                context.Products.AsNoTracking().Where(product => product.Id == item.ProductId && (product.UserId == userId || product.Visibility == Visibility.Public)).Select(product => (string?)product.BaseUnit.ToString()).SingleOrDefault(),
                context.Products.AsNoTracking().Where(product => product.Id == item.ProductId && (product.UserId == userId || product.Visibility == Visibility.Public)).Select(product => (double?)product.BaseAmount).SingleOrDefault(),
                context.Products.AsNoTracking().Where(product => product.Id == item.ProductId && (product.UserId == userId || product.Visibility == Visibility.Public)).Select(product => (double?)product.CaloriesPerBase).SingleOrDefault(),
                context.Products.AsNoTracking().Where(product => product.Id == item.ProductId && (product.UserId == userId || product.Visibility == Visibility.Public)).Select(product => (double?)product.ProteinsPerBase).SingleOrDefault(),
                context.Products.AsNoTracking().Where(product => product.Id == item.ProductId && (product.UserId == userId || product.Visibility == Visibility.Public)).Select(product => (double?)product.FatsPerBase).SingleOrDefault(),
                context.Products.AsNoTracking().Where(product => product.Id == item.ProductId && (product.UserId == userId || product.Visibility == Visibility.Public)).Select(product => (double?)product.CarbsPerBase).SingleOrDefault(),
                context.Products.AsNoTracking().Where(product => product.Id == item.ProductId && (product.UserId == userId || product.Visibility == Visibility.Public)).Select(product => (double?)product.FiberPerBase).SingleOrDefault(),
                context.Products.AsNoTracking().Where(product => product.Id == item.ProductId && (product.UserId == userId || product.Visibility == Visibility.Public)).Select(product => (double?)product.AlcoholPerBase).SingleOrDefault(),
                context.Products.AsNoTracking().Where(product => product.Id == item.ProductId && (product.UserId == userId || product.Visibility == Visibility.Public)).Select(product => (ProductType?)product.ProductType).SingleOrDefault(),
                item.RecipeId.HasValue ? item.RecipeId.Value.Value : null,
                item.SnapshotName,
                item.SnapshotImageUrl,
                item.SnapshotBaseAmount.HasValue ? 1 : (int?)null,
                item.SnapshotCaloriesPerBase,
                item.SnapshotProteinsPerBase,
                item.SnapshotFatsPerBase,
                item.SnapshotCarbsPerBase,
                item.SnapshotFiberPerBase,
                item.SnapshotAlcoholPerBase,
                item.SourceAiItemId.HasValue ? item.SourceAiItemId.Value.Value : null,
                item.Origin.ToString()))
            .ToListAsync(cancellationToken);

        return items
            .OrderBy(item => item.ItemId)
            .Select(ToReadModel)
            .ToList();
    }

    private static MealItemDisplayReadModel ToReadModel(MealItemDisplayProjection item) {
        double? calories = item.SnapshotCaloriesPerBase ?? item.ProductCaloriesPerBase;
        double? proteins = item.SnapshotProteinsPerBase ?? item.ProductProteinsPerBase;
        double? fats = item.SnapshotFatsPerBase ?? item.ProductFatsPerBase;
        double? carbs = item.SnapshotCarbsPerBase ?? item.ProductCarbsPerBase;
        double? fiber = item.SnapshotFiberPerBase ?? item.ProductFiberPerBase;
        double? alcohol = item.SnapshotAlcoholPerBase ?? item.ProductAlcoholPerBase;
        FoodQualityScore? productQuality = FoodQualityScore.CalculateIfComplete(
            calories, proteins, fats, carbs, fiber, alcohol, item.ProductType);
        bool hasNutritionSnapshot = item is { SnapshotBaseAmount: not null, SnapshotCaloriesPerBase: not null, SnapshotProteinsPerBase: not null, SnapshotFatsPerBase: not null, SnapshotCarbsPerBase: not null, SnapshotFiberPerBase: not null, SnapshotAlcoholPerBase: not null };

        return new MealItemDisplayReadModel(
            item.ItemId,
            item.MealIdValue,
            item.Amount,
            item.ProductId,
            item.SnapshotName ?? item.ProductName,
            item.SnapshotImageUrl ?? item.ProductImageUrl,
            item.SnapshotUnit ?? item.ProductBaseUnit,
            item.SnapshotBaseAmount ?? item.ProductBaseAmount,
            calories,
            proteins,
            fats,
            carbs,
            fiber,
            alcohol,
            productQuality?.Score,
            productQuality?.Grade.ToString().ToLowerInvariant(),
            item.RecipeId,
            item.SnapshotName ?? item.RecipeName,
            item.SnapshotImageUrl ?? item.RecipeImageUrl,
            hasNutritionSnapshot ? 1 : item.RecipeServings,
            item.SnapshotCaloriesPerBase ?? item.RecipeTotalCalories,
            item.SnapshotProteinsPerBase ?? item.RecipeTotalProteins,
            item.SnapshotFatsPerBase ?? item.RecipeTotalFats,
            item.SnapshotCarbsPerBase ?? item.RecipeTotalCarbs,
            item.SnapshotFiberPerBase ?? item.RecipeTotalFiber,
            item.SnapshotAlcoholPerBase ?? item.RecipeTotalAlcohol,
            item.SourceAiItemId,
            item.Origin) {
            RecipeTotalGrams = item.SnapshotRecipeGramsPerServing,
            ProductMeasurementRevision = item.ProductId.HasValue ? item.SnapshotProductRevision : null,
            UnknownNutrients = ProductNutrientFields.Format(item.SnapshotUnknownNutrients),
        };
    }
}
