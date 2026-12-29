using System.Globalization;
using FoodDiary.Modules.Recipes.Domain.Entities;

namespace FoodDiary.Modules.Recipes.Application.Mappings;

internal static class PublishedIngredientText {
    public static string FormatAmount(double quantity, string? unit) {
        string amount = quantity.ToString(CultureInfo.InvariantCulture);
        if (unit is null) {
            return amount;
        }

        string text = $"{amount} {unit}";
        if (text.Length <= RecipeIngredient.AmountTextMaxLength) {
            return text;
        }

        // A valid public unit can fill the whole amount field. Keep complete graphemes.
        int length = amount.Length;
        while (length < RecipeIngredient.AmountTextMaxLength - 1) {
            int next = length + StringInfo.GetNextTextElementLength(text.AsSpan(length));
            if (next >= RecipeIngredient.AmountTextMaxLength) {
                break;
            }
            length = next;
        }
        return text[..length] + "…";
    }
}
