using FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteRecipes.Models;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteRecipes;

namespace FoodDiary.Modules.Favorites.Application.FavoriteRecipes.Mappings;

public static class FavoriteRecipeMappings {
    public static FavoriteRecipeLinkModel ToModel(this FavoriteRecipeLinkReadModel link) =>
        new(link.Id, link.RecipeId, link.PreferredServings, link.PreferredServingRevision);

    public static FavoriteRecipeModel ToModel(this FavoriteRecipe favorite, FavoriteRecipeSourceModel recipe) {
        int totalTime = (recipe.PrepTime ?? 0) + (recipe.CookTime ?? 0);

        return new FavoriteRecipeModel(
            favorite.Id.Value,
            favorite.RecipeId.Value,
            favorite.Name,
            favorite.CreatedAtUtc,
            recipe.Name,
            recipe.ImageUrl,
            recipe.TotalCalories ?? recipe.ManualCalories,
            recipe.Servings,
            totalTime > 0 ? totalTime : null,
            recipe.IngredientCount) {
            TotalProteins = recipe.TotalProteins,
            TotalFats = recipe.TotalFats,
            TotalCarbs = recipe.TotalCarbs,
            TotalFiber = recipe.TotalFiber,
            TotalAlcohol = recipe.TotalAlcohol,
            UnknownNutrients = recipe.UnknownNutrients,
            CookedWeightGrams = recipe.CookedWeightGrams,
            ServingRevision = recipe.ServingRevision,
            PreferredServings = string.Equals(recipe.ServingRevision, favorite.PreferredServingRevision, StringComparison.Ordinal)
                ? favorite.PreferredServings : null,
        };
    }

    public static FavoriteRecipeModel ToModel(this FavoriteRecipeReadModel favorite) {
        int totalTime = (favorite.PrepTime ?? 0) + (favorite.CookTime ?? 0);

        return new FavoriteRecipeModel(
            favorite.Id,
            favorite.RecipeId,
            favorite.Name,
            favorite.CreatedAtUtc,
            favorite.RecipeName,
            favorite.ImageUrl,
            favorite.TotalCalories,
            favorite.Servings,
            totalTime > 0 ? totalTime : null,
            favorite.IngredientCount) {
            TotalProteins = favorite.TotalProteins,
            TotalFats = favorite.TotalFats,
            TotalCarbs = favorite.TotalCarbs,
            TotalFiber = favorite.TotalFiber,
            TotalAlcohol = favorite.TotalAlcohol,
            UnknownNutrients = favorite.UnknownNutrients,
            CookedWeightGrams = favorite.CookedWeightGrams,
            ServingRevision = favorite.ServingRevision,
            PreferredServings = favorite.PreferredServings,
            IngredientNames = favorite.IngredientNames,
        };
    }
}
