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
        return MealModelFactory.Create(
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
            isFavorite,
            favoriteMealId,
            meal.Items.Select(ToItemModel),
            meal.AiSessions.Select(ToAiSessionModel),
            isOwnedByCurrentUser ? meal.Revision : null);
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
            RecipeTotalGrams = item.RecipeTotalGrams,
            RecipeServingRevision = item.RecipeId is { } recipeId && item.RecipeServings is { } servings
                ? RecipeServingRevision.Create(recipeId, servings, item.RecipeTotalCalories, item.RecipeTotalProteins,
                    item.RecipeTotalFats, item.RecipeTotalCarbs, item.RecipeTotalFiber, item.RecipeTotalAlcohol, item.UnknownNutrients, item.RecipeTotalGrams)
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
            MealModelFactory.OrderAiItems(session.Items.Select(ToAiItemModel)));
    }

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
