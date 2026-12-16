using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.FoodQuality.ValueObjects;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Meals.Service.Contracts.Models;

namespace FoodDiary.Modules.Meals.Application.Mappings;

public static class MealMappings {
    public static MealModel ToModel(
        this MealProjectionReadModel meal,
        bool isOwnedByCurrentUser = true,
        bool isFavorite = false,
        Guid? favoriteMealId = null) {
        var items = meal.Items
            .OrderBy(static i => i.Id)
            .Select(ToItemModel)
            .ToList();

        var aiSessions = meal.AiSessions
            .OrderBy(static s => s.RecognizedAtUtc)
            .Select(ToAiSessionModel)
            .ToList();

        double effectiveCalories = meal.IsNutritionAutoCalculated ? meal.TotalCalories : meal.ManualCalories ?? meal.TotalCalories;
        double effectiveProteins = meal.IsNutritionAutoCalculated ? meal.TotalProteins : meal.ManualProteins ?? meal.TotalProteins;
        double effectiveFats = meal.IsNutritionAutoCalculated ? meal.TotalFats : meal.ManualFats ?? meal.TotalFats;
        double effectiveCarbs = meal.IsNutritionAutoCalculated ? meal.TotalCarbs : meal.ManualCarbs ?? meal.TotalCarbs;
        double effectiveFiber = meal.IsNutritionAutoCalculated ? meal.TotalFiber : meal.ManualFiber ?? meal.TotalFiber;
        double effectiveAlcohol = meal.IsNutritionAutoCalculated ? meal.TotalAlcohol : meal.ManualAlcohol ?? meal.TotalAlcohol;
        var quality = FoodQualityScore.Calculate(
            effectiveCalories,
            effectiveProteins,
            effectiveFats,
            effectiveCarbs,
            effectiveFiber,
            effectiveAlcohol);

        return new MealModel(
            meal.Id,
            meal.Date,
            meal.MealType?.ToString(),
            isOwnedByCurrentUser ? meal.Comment : null,
            meal.ImageUrl,
            meal.ImageAssetId,
            meal.TotalCalories,
            meal.TotalProteins,
            meal.TotalFats,
            meal.TotalCarbs,
            meal.TotalFiber,
            meal.TotalAlcohol,
            meal.IsNutritionAutoCalculated,
            meal.ManualCalories,
            meal.ManualProteins,
            meal.ManualFats,
            meal.ManualCarbs,
            meal.ManualFiber,
            meal.ManualAlcohol,
            meal.PreMealSatietyLevel,
            meal.PostMealSatietyLevel,
            quality.Score,
            quality.Grade.ToString().ToLowerInvariant(),
            isFavorite,
            favoriteMealId,
            items,
            aiSessions) {
            Revision = isOwnedByCurrentUser ? meal.Revision : null,
        };
    }

    private static MealItemModel ToItemModel(MealItemProjectionReadModel item) {
        FoodQualityScore? quality = FoodQualityScore.CalculateIfComplete(
            item.ProductCaloriesPerBase,
            item.ProductProteinsPerBase,
            item.ProductFatsPerBase,
            item.ProductCarbsPerBase,
            item.ProductFiberPerBase,
            item.ProductAlcoholPerBase,
            item.ProductType);

        return new MealItemModel(
            item.Id,
            item.MealId,
            item.Amount,
            item.ProductId,
            item.ProductName,
            item.ProductImageUrl,
            item.ProductBaseUnit,
            item.ProductBaseAmount,
            item.ProductCaloriesPerBase,
            item.ProductProteinsPerBase,
            item.ProductFatsPerBase,
            item.ProductCarbsPerBase,
            item.ProductFiberPerBase,
            item.ProductAlcoholPerBase,
            item.RecipeId,
            item.RecipeName,
            item.RecipeImageUrl,
            item.RecipeServings,
            item.RecipeTotalCalories,
            item.RecipeTotalProteins,
            item.RecipeTotalFats,
            item.RecipeTotalCarbs,
            item.RecipeTotalFiber,
            item.RecipeTotalAlcohol,
            quality?.Score,
            quality?.Grade.ToString().ToLowerInvariant(),
            item.SourceAiItemId,
            item.Origin.ToString()) {
            RecipeServingRevision = item.RecipeId is { } recipeId && item.RecipeServings is { } servings
                ? RecipeServingRevision.Create(recipeId, servings, item.RecipeTotalCalories, item.RecipeTotalProteins,
                    item.RecipeTotalFats, item.RecipeTotalCarbs, item.RecipeTotalFiber, item.RecipeTotalAlcohol, item.UnknownNutrients, totalGrams: null)
                : null,
            ProductMeasurementRevision = item.ProductMeasurementRevision,
            UnknownNutrients = ProductNutrientFields.Format(item.UnknownNutrients),
        };
    }

    private static MealAiSessionModel ToAiSessionModel(MealAiSessionProjectionReadModel session) {
        return new MealAiSessionModel(
            session.Id,
            session.MealId,
            session.ImageAssetId,
            session.ImageUrl,
            session.Source.ToString(),
            session.Status.ToString(),
            session.RecognizedAtUtc,
            session.Notes,
            OrderAiItems(session.Items.Select(ToAiItemModel)));
    }

    private static List<MealAiItemModel> OrderAiItems(IEnumerable<MealAiItemModel> items) =>
        [.. items.OrderByDescending(item => item.Calories)
            .ThenBy(item => item.NameEn, StringComparer.OrdinalIgnoreCase)
            .ThenBy(item => item.Amount)
            .ThenBy(item => item.Unit, StringComparer.OrdinalIgnoreCase)
            .ThenBy(item => item.Id)];

    private static MealAiItemModel ToAiItemModel(MealAiItemProjectionReadModel aiItem) {
        return new MealAiItemModel(
            aiItem.Id,
            aiItem.SessionId,
            aiItem.NameEn,
            aiItem.NameLocal,
            aiItem.Amount,
            aiItem.Unit,
            aiItem.Calories,
            aiItem.Proteins,
            aiItem.Fats,
            aiItem.Carbs,
            aiItem.Fiber,
            aiItem.Alcohol,
            aiItem.Confidence,
            aiItem.Resolution.ToString());
    }

}
