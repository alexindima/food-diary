using System.Runtime.InteropServices;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;

namespace FoodDiary.Modules.Meals.Domain.ValueObjects;

/// <summary>The single-serving basis shared by a diary preview and its persisted copy.</summary>
[StructLayout(LayoutKind.Auto)]
public readonly record struct RecipeServingSnapshot(
    double Calories, double Proteins, double Fats, double Carbs, double Fiber, double Alcohol,
    ProductNutrient UnknownNutrients, double? Grams) {
    public static RecipeServingSnapshot FromTotals(
        int servings, double? totalCalories, double? totalProteins, double? totalFats, double? totalCarbs,
        double? totalFiber, double? totalAlcohol, ProductNutrient unknownNutrients, double? totalGrams) {
        if (servings <= 0) {
            throw new ArgumentOutOfRangeException(nameof(servings), "Servings must be positive.");
        }
        double? gramsPerServing = totalGrams / servings;
        if (gramsPerServing is { } grams && (!double.IsFinite(grams) || grams <= 0)) {
            throw new ArgumentOutOfRangeException(nameof(totalGrams), "Serving weight must be finite and positive.");
        }

        return new RecipeServingSnapshot(
            (totalCalories ?? 0) / servings,
            (totalProteins ?? 0) / servings,
            (totalFats ?? 0) / servings,
            (totalCarbs ?? 0) / servings,
            (totalFiber ?? 0) / servings,
            (totalAlcohol ?? 0) / servings,
            unknownNutrients |
                (totalCalories.HasValue ? ProductNutrient.None : ProductNutrient.Calories) |
                (totalProteins.HasValue ? ProductNutrient.None : ProductNutrient.Proteins) |
                (totalFats.HasValue ? ProductNutrient.None : ProductNutrient.Fats) |
                (totalCarbs.HasValue ? ProductNutrient.None : ProductNutrient.Carbs) |
                (totalFiber.HasValue ? ProductNutrient.None : ProductNutrient.Fiber) |
                (totalAlcohol.HasValue ? ProductNutrient.None : ProductNutrient.Alcohol),
            gramsPerServing);
    }
}
