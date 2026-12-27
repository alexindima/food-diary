using FoodDiary.Modules.Products.FoodQuality.ValueObjects;

namespace FoodDiary.Modules.Meals.Service.Contracts.Models;

public static class MealModelFactory {
    public static MealModel Create(
        Guid id,
        DateTime date,
        string? mealType,
        string? comment,
        string? imageUrl,
        Guid? imageAssetId,
        double totalCalories,
        double totalProteins,
        double totalFats,
        double totalCarbs,
        double totalFiber,
        double totalAlcohol,
        bool isNutritionAutoCalculated,
        double? manualCalories,
        double? manualProteins,
        double? manualFats,
        double? manualCarbs,
        double? manualFiber,
        double? manualAlcohol,
        int preMealSatietyLevel,
        int postMealSatietyLevel,
        bool isFavorite,
        Guid? favoriteMealId,
        IEnumerable<MealItemModel> items,
        IEnumerable<MealAiSessionModel> aiSessions,
        string? revision = null) {
        var quality = FoodQualityScore.Calculate(
            isNutritionAutoCalculated ? totalCalories : manualCalories ?? totalCalories,
            isNutritionAutoCalculated ? totalProteins : manualProteins ?? totalProteins,
            isNutritionAutoCalculated ? totalFats : manualFats ?? totalFats,
            isNutritionAutoCalculated ? totalCarbs : manualCarbs ?? totalCarbs,
            isNutritionAutoCalculated ? totalFiber : manualFiber ?? totalFiber,
            isNutritionAutoCalculated ? totalAlcohol : manualAlcohol ?? totalAlcohol);

        return new MealModel(
            id,
            date,
            mealType,
            comment,
            imageUrl,
            imageAssetId,
            totalCalories,
            totalProteins,
            totalFats,
            totalCarbs,
            totalFiber,
            totalAlcohol,
            isNutritionAutoCalculated,
            manualCalories,
            manualProteins,
            manualFats,
            manualCarbs,
            manualFiber,
            manualAlcohol,
            preMealSatietyLevel,
            postMealSatietyLevel,
            quality.Score,
            quality.Grade.ToString().ToLowerInvariant(),
            isFavorite,
            favoriteMealId,
            [.. items.OrderBy(static item => item.Id)],
            [.. aiSessions.OrderBy(static session => session.RecognizedAtUtc).ThenBy(static session => session.Id)]) {
            Revision = revision,
        };
    }

    public static IReadOnlyList<MealAiItemModel> OrderAiItems(IEnumerable<MealAiItemModel> items) =>
        [.. items.OrderByDescending(item => item.Calories)
            .ThenBy(item => item.NameEn, StringComparer.OrdinalIgnoreCase)
            .ThenBy(item => item.Amount)
            .ThenBy(item => item.Unit, StringComparer.OrdinalIgnoreCase)
            .ThenBy(item => item.Id)];
}
