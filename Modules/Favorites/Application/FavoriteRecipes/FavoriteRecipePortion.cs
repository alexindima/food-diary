using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteRecipes.Common;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteRecipes;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Results;

namespace FoodDiary.Modules.Favorites.Application.FavoriteRecipes;

internal static class FavoriteRecipePortion {
    public static bool IsValid(double? amount) =>
        amount is null or (> 0 and <= RecipeServingQuantity.MaxValue);

    public static Error? Apply(FavoriteRecipe favorite, double? servings, string? expectedRevision, string? currentRevision) {
        if (!IsValid(servings)) {
            return Errors.Validation.Invalid("PreferredServings", "Invalid number of servings.");
        }
        if (string.IsNullOrWhiteSpace(expectedRevision)) {
            return Errors.Validation.Invalid("ExpectedServingRevision", "The original serving revision is required.");
        }
        if (!string.Equals(currentRevision, expectedRevision, StringComparison.Ordinal)) {
            return FavoriteRecipeErrors.ServingChanged;
        }

        favorite.UpdatePreferredServings(servings is { } value ? RecipeServingQuantity.FromServings(value) : null, currentRevision);
        return null;
    }
}
