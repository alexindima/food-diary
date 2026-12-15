using System.Security.Cryptography;
using System.Text.Json;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;

namespace FoodDiary.Modules.Recipes.Contracts.Models;

/// <summary>The public basis of a serving. Private editor data and usage counts never enter this token.</summary>
public static class RecipeServingRevision {
    public static string Create(Guid id, int servings, double? calories, double? proteins, double? fats,
        double? carbs, double? fiber, double? alcohol, ProductNutrient unknownNutrients) {
        byte[] basis = JsonSerializer.SerializeToUtf8Bytes(new {
            id, servings, calories, proteins, fats, carbs, fiber, alcohol, unknownNutrients,
        });
        return Convert.ToHexStringLower(SHA256.HashData(basis));
    }
}
