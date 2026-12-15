using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.Nutrition;

namespace FoodDiary.Modules.Recipes.Application.Services;

public static class RecipeNutritionCalculator {
    public static RecipeNutritionSummary Calculate(Recipe recipe) {
        int missing = 0;
        ProductNutrient unknown = ProductNutrient.None;
        foreach (RecipeIngredient ingredient in recipe.Steps.SelectMany(step => step.Ingredients)) {
            missing = (int)Math.Min(int.MaxValue, (long)missing + ingredient.MissingIngredientCount);
            unknown |= ingredient.UnknownNutrients;
        }
        RecipeNutritionValues values = RecipeNutritionPolicy.Calculate(
            recipe.Steps.SelectMany(step => step.Ingredients).Select(ingredient => RecipeNutritionIngredient.FromStoredSources(
                ingredient.Amount,
                ingredient.ProductSnapshot?.BaseAmount,
                ingredient.ProductSnapshot is { } product
                    ? new RecipeNutritionValues(product.CaloriesPerBase, product.ProteinsPerBase, product.FatsPerBase,
                        product.CarbsPerBase, product.FiberPerBase, product.AlcoholPerBase) : null,
                ingredient.NestedRecipe?.Servings,
                ingredient.NestedRecipe is { } nested
                    ? new RecipeNutritionValues(nested.TotalCalories, nested.TotalProteins, nested.TotalFats,
                        nested.TotalCarbs, nested.TotalFiber, nested.TotalAlcohol) : null)),
            new RecipeNutritionValues(recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats,
                recipe.TotalCarbs, recipe.TotalFiber, recipe.TotalAlcohol), missing > 0);
        return new(values.TotalCalories, values.TotalProteins, values.TotalFats,
            values.TotalCarbs, values.TotalFiber, values.TotalAlcohol) { MissingIngredientCount = missing, UnknownNutrients = unknown };
    }
}
