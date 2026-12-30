using System.Security.Cryptography;
using System.Text.Json;

using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Domain.Entities;

namespace FoodDiary.Modules.Recipes.Application.Mappings;

public static class RecipeEditRevision {
    public static string GetEditRevision(this Recipe recipe) =>
        recipe.ToModel(usageCount: 0, isOwnedByCurrentUser: true).Revision!;

    // A redacted reference has neither an accessible ID nor an authored text ingredient.
    // Unknown nutrient values alone do not make a composition incomplete for editing.
    internal static bool HasHiddenIngredients(this RecipeModel recipe) =>
        recipe.Steps.Any(step => step.Ingredients.Any(item =>
            item.ProductId is null && item.NestedRecipeId is null && string.IsNullOrWhiteSpace(item.TextName)));

    // Use one canonical editor representation for both SQL projections and staged writes.
    // Ignore mutable enrichment from the product catalog and derived nutrition.
    internal static RecipeModel WithEditRevision(this RecipeModel recipe) {
        if (!recipe.IsOwnedByCurrentUser) {
            return recipe;
        }

        var state = new {
            recipe.Id,
            recipe.Name,
            recipe.Description,
            recipe.Comment,
            recipe.Category,
            recipe.Visibility,
            recipe.Language,
            recipe.LanguageConfirmed,
            recipe.PrepTime,
            recipe.CookTime,
            recipe.Servings,
            recipe.CookedWeightGrams,
            recipe.ImageUrl,
            recipe.ImageAssetId,
            recipe.Images,
            recipe.IsNutritionAutoCalculated,
            recipe.ManualCalories,
            recipe.ManualProteins,
            recipe.ManualFats,
            recipe.ManualCarbs,
            recipe.ManualFiber,
            recipe.ManualAlcohol,
            Steps = recipe.Steps.OrderBy(step => step.StepNumber).Select(step => new {
                step.Id,
                step.StepNumber,
                step.Title,
                step.Instruction,
                step.ImageUrl,
                step.ImageAssetId,
                step.Images,
                Ingredients = step.Ingredients.Select(item => new {
                    item.Id,
                    item.ProductId,
                    item.NestedRecipeId,
                    item.Amount,
                    item.TextName,
                    item.AmountText,
                }),
            }),
        };
        string revision = Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(state)));
        // Invalidate legacy editor tokens for incomplete projections, including for scalar patches.
        return recipe with { Revision = recipe.HasHiddenIngredients() ? $"{revision}.partial" : revision };
    }
}
