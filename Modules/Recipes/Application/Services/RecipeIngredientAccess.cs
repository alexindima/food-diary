using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Services;

internal static class RecipeIngredientAccess {
    // Visibility belongs to the referenced ingredient. Owning the parent recipe does not grant access.
    public static bool CanRead(RecipeIngredientProductSnapshot product, UserId? viewer) =>
        product.Visibility == Visibility.Public || product.OwnerUserId == viewer?.Value;

    public static bool CanRead(Recipe recipe, UserId? viewer) =>
        recipe.Visibility == Visibility.Public || recipe.UserId == viewer;
}
