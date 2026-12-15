using FoodDiary.Modules.Products.FoodQuality.ValueObjects;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Models;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Meals.Service.Contracts.Models;

namespace FoodDiary.Modules.Dashboard.Application.Services;

internal static class DashboardMealsMapper {
    public static DashboardMealsModel ToModel(DashboardMealsReadModel response) {
        return new DashboardMealsModel(
            [.. response.Items.Select(ToMealModel)],
            response.TotalItems);
    }

    private static MealModel ToMealModel(DashboardMealReadModel meal) {
        FoodQualityScore quality = CalculateMealQuality(meal);

        return new MealModel(
            meal.Id,
            meal.Date,
            meal.MealType,
            meal.Comment,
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
            meal.IsFavorite,
            meal.FavoriteMealId,
            [.. meal.Items.OrderBy(item => item.Id).Select(ToMealItemModel)],
            [.. meal.AiSessions.OrderBy(session => session.RecognizedAtUtc).Select(ToMealAiSessionModel)]);
    }

    private static FoodQualityScore CalculateMealQuality(DashboardMealReadModel meal) {
        double effectiveCalories = meal.IsNutritionAutoCalculated ? meal.TotalCalories : meal.ManualCalories ?? meal.TotalCalories;
        double effectiveProteins = meal.IsNutritionAutoCalculated ? meal.TotalProteins : meal.ManualProteins ?? meal.TotalProteins;
        double effectiveFats = meal.IsNutritionAutoCalculated ? meal.TotalFats : meal.ManualFats ?? meal.TotalFats;
        double effectiveCarbs = meal.IsNutritionAutoCalculated ? meal.TotalCarbs : meal.ManualCarbs ?? meal.TotalCarbs;
        double effectiveFiber = meal.IsNutritionAutoCalculated ? meal.TotalFiber : meal.ManualFiber ?? meal.TotalFiber;
        double effectiveAlcohol = meal.IsNutritionAutoCalculated ? meal.TotalAlcohol : meal.ManualAlcohol ?? meal.TotalAlcohol;

        return FoodQualityScore.Calculate(
            effectiveCalories,
            effectiveProteins,
            effectiveFats,
            effectiveCarbs,
            effectiveFiber,
            effectiveAlcohol);
    }

    private static MealItemModel ToMealItemModel(DashboardMealItemReadModel item) {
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
            item.ProductQualityScore,
            item.ProductQualityGrade,
            item.SourceAiItemId,
            item.Origin) {
            ProductMeasurementRevision = item.ProductMeasurementRevision,
            UnknownNutrients = item.UnknownNutrients,
        };
    }

    private static MealAiSessionModel ToMealAiSessionModel(DashboardMealAiSessionReadModel session) {
        return new MealAiSessionModel(
            session.Id,
            session.MealId,
            session.ImageAssetId,
            session.ImageUrl,
            session.Source,
            session.Status,
            session.RecognizedAtUtc,
            session.Notes,
            [.. session.Items.OrderBy(item => item.Id).Select(ToMealAiItemModel)]);
    }

    private static MealAiItemModel ToMealAiItemModel(DashboardMealAiItemReadModel item) {
        return new MealAiItemModel(
            item.Id,
            item.SessionId,
            item.NameEn,
            item.NameLocal,
            item.Amount,
            item.Unit,
            item.Calories,
            item.Proteins,
            item.Fats,
            item.Carbs,
            item.Fiber,
            item.Alcohol,
            item.Confidence,
            item.Resolution);
    }
}
