using FoodDiary.Results;
using FoodDiary.Modules.Recipes.Domain.Entities;

namespace FoodDiary.Modules.Recipes.Application.Services;

internal static class RecipeNutritionApplier {
    public static Result ApplyAfterStepReplacement(
        Recipe recipe,
        bool calculateNutritionAutomatically,
        double? manualCalories,
        double? manualProteins,
        double? manualFats,
        double? manualCarbs,
        double? manualFiber,
        double? manualAlcohol) {
        if (calculateNutritionAutomatically) {
            recipe.EnableAutoNutrition();
            // The complete replacement is known here. Partial reads still rely on stored totals.
            if (recipe.Steps.All(step => step.Ingredients.Count == 0)) {
                recipe.SetMissingIngredientCount(0);
                recipe.ApplyComputedNutrition(calories: null, proteins: null, fats: null,
                    carbs: null, fiber: null, alcohol: null);
            }
            return Result.Success();
        }

        Result<(double Calories, double Proteins, double Fats, double Carbs, double Fiber, double Alcohol)> manualNutritionResult = RecipeManualNutritionValidator.Validate(
            manualCalories,
            manualProteins,
            manualFats,
            manualCarbs,
            manualFiber,
            manualAlcohol);
        if (manualNutritionResult.IsFailure) {
            return manualNutritionResult;
        }

        (double calories, double proteins, double fats, double carbs, double fiber, double alcohol) = manualNutritionResult.Value;
        recipe.SetManualNutrition(
            calories,
            proteins,
            fats,
            carbs,
            fiber,
            alcohol);
        return Result.Success();
    }
}
