using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Domain.Entities;

namespace FoodDiary.Modules.Recipes.Application.Services;

public static class RecipeNutritionUpdater {
    public static async Task EnsureNutritionAsync(
        Recipe recipe,
        IRecipeNutritionWriter nutritionWriter,
        CancellationToken cancellationToken = default) {
        if (!recipe.IsNutritionAutoCalculated) {
            return;
        }

        RecipeNutritionSummary summary = RecipeNutritionCalculator.Calculate(recipe);
        // The policy has already rounded the totals. Even one hundredth scales in a parent recipe.
        var stored = new RecipeNutritionSummary(
            recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats,
            recipe.TotalCarbs, recipe.TotalFiber, recipe.TotalAlcohol) {
            MissingIngredientCount = recipe.MissingIngredientCount,
            UnknownNutrients = recipe.UnknownNutrients,
        };
        if (summary == stored) {
            return;
        }

        recipe.SetMissingIngredientCount(summary.MissingIngredientCount, summary.UnknownNutrients);
        recipe.ApplyComputedNutrition(
            summary.TotalCalories,
            summary.TotalProteins,
            summary.TotalFats,
            summary.TotalCarbs,
            summary.TotalFiber,
            summary.TotalAlcohol);
        await nutritionWriter.UpdateNutritionAsync(recipe, cancellationToken);
    }
}
