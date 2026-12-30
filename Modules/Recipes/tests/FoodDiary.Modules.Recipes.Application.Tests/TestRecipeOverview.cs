using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Contracts.Models;

using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Tests;

[ExcludeFromCodeCoverage]
internal static class TestRecipeOverview {
    public static RecipeIngredientInput Ingredient(Recipe nested, double amount = 1) =>
        new(ProductId: null, NestedRecipeId: nested.Id.Value, Amount: amount) {
            ExpectedRecipeRevision = From(nested, nested.UserId).ServingRevision,
        };

    public static RecipeOverviewReadItem From(Recipe recipe, UserId currentUserId, int usageCount = 0) {
        RecipeModel model = recipe.ToModel(usageCount, recipe.UserId == currentUserId);
        // Graph fixtures represent links even when their referenced entities are not loaded.
        var links = recipe.Steps.SelectMany(step => step.Ingredients)
            .ToDictionary(ingredient => ingredient.Id.Value);
        return new(
            recipe.Id,
            recipe.UserId,
            model.Name,
            model.Description,
            model.Comment,
            model.Category,
            model.ImageUrl,
            recipe.ImageAssetId,
            model.PrepTime,
            model.CookTime,
            model.Servings,
            model.TotalCalories,
            model.TotalProteins,
            model.TotalFats,
            model.TotalCarbs,
            model.TotalFiber,
            model.TotalAlcohol,
            model.IsNutritionAutoCalculated,
            model.ManualCalories,
            model.ManualProteins,
            model.ManualFats,
            model.ManualCarbs,
            model.ManualFiber,
            model.ManualAlcohol,
            recipe.Visibility,
            model.UsageCount,
            model.CreatedAt,
            model.IsOwnedByCurrentUser,
            model.QualityScore,
            model.QualityGrade,
            [.. model.Steps.Select(step => new RecipeOverviewStepReadItem(
                step.Id,
                step.StepNumber,
                step.Title,
                step.Instruction,
                step.ImageUrl,
                step.ImageAssetId,
                [.. step.Ingredients.Select(ingredient => new RecipeOverviewIngredientReadItem(
                    ingredient.Id,
                    ingredient.Amount,
                    links[ingredient.Id].ProductId?.Value,
                    ingredient.ProductName,
                    ingredient.ProductBaseUnit,
                    ingredient.ProductBaseAmount,
                    ingredient.ProductCaloriesPerBase,
                    ingredient.ProductProteinsPerBase,
                    ingredient.ProductFatsPerBase,
                    ingredient.ProductCarbsPerBase,
                    ingredient.ProductFiberPerBase,
                    ingredient.ProductAlcoholPerBase,
                    links[ingredient.Id].NestedRecipeId?.Value,
                    ingredient.NestedRecipeName,
                    ingredient.NestedRecipeServings,
                    ingredient.NestedRecipeTotalCalories,
                    ingredient.NestedRecipeTotalProteins,
                    ingredient.NestedRecipeTotalFats,
                    ingredient.NestedRecipeTotalCarbs,
                    ingredient.NestedRecipeTotalFiber,
                    ingredient.NestedRecipeTotalAlcohol))]))]) { CookedWeightGrams = model.CookedWeightGrams };
    }
}
