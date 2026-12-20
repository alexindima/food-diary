using System.Security.Cryptography;
using System.Text.Json;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;

namespace FoodDiary.Modules.Recipes.Contracts.Models;

/// <summary>The public basis of a serving. Private editor data and usage counts never enter this token.</summary>
public static class RecipeServingRevision {
    public static string Create(Guid id, int servings, double? calories, double? proteins, double? fats,
        double? carbs, double? fiber, double? alcohol, ProductNutrient unknownNutrients, double? totalGrams) {
        byte[] basis = JsonSerializer.SerializeToUtf8Bytes(new {
            id,
            servings,
            calories,
            proteins,
            fats,
            carbs,
            fiber,
            alcohol,
            unknownNutrients,
            totalGrams,
        });
        return Convert.ToHexStringLower(SHA256.HashData(basis));
    }

    // Mass is available only when the full composition is known in grams. A missing mass
    // (including nested recipes, pieces and volumes) must never look like a measured zero.
    public static double? TotalGrams(IEnumerable<(double Amount, string? Unit)> ingredients) {
        double total = 0;
        foreach ((double amount, string? unit) in ingredients) {
            if (!string.Equals(unit, nameof(MeasurementUnit.G), StringComparison.OrdinalIgnoreCase) ||
                !double.IsFinite(amount) || amount <= 0) {
                return null;
            }
            total += amount;
        }
        return total > 0 && double.IsFinite(total) ? total : null;
    }
}
