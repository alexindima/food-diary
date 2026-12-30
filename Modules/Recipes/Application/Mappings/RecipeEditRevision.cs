using System.Security.Cryptography;
using System.Text.Json;

using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Domain.Entities;

namespace FoodDiary.Modules.Recipes.Application.Mappings;

public static class RecipeEditRevision {
    public static string GetEditRevision(this Recipe recipe) =>
        recipe.ToModel(usageCount: 0, isOwnedByCurrentUser: true).Revision!;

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
        return recipe with { Revision = Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(state))) };
    }
}
