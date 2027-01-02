using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Application.Models;

namespace FoodDiary.Modules.Recipes.Application.Mappings;

public static class RecipeOverviewReadMappings {
    public static RecipeModel WithFavorite(this RecipeModel model, FavoriteRecipeLinkModel? favorite) =>
        favorite is null ? model : model with {
            IsFavorite = true,
            FavoriteRecipeId = favorite.Id,
            PreferredServings = favorite.ServingsFor(model.ServingRevision),
        };

    public static RecipeModel ToModel(
        this RecipeOverviewReadItem recipe,
        bool isFavorite = false,
        Guid? favoriteRecipeId = null) {
        var model = new RecipeModel(
            recipe.Id.Value,
            recipe.Name,
            recipe.Description,
            recipe.Comment,
            recipe.Category,
            recipe.ImageUrl,
            recipe.ImageAssetId?.Value,
            recipe.PrepTime,
            recipe.CookTime,
            recipe.Servings,
            recipe.TotalCalories,
            recipe.TotalProteins,
            recipe.TotalFats,
            recipe.TotalCarbs,
            recipe.TotalFiber,
            recipe.TotalAlcohol,
            recipe.IsNutritionAutoCalculated,
            recipe.ManualCalories,
            recipe.ManualProteins,
            recipe.ManualFats,
            recipe.ManualCarbs,
            recipe.ManualFiber,
            recipe.ManualAlcohol,
            recipe.Visibility.ToString(),
            recipe.UsageCount,
            recipe.CreatedOnUtc,
            recipe.IsOwnedByCurrentUser,
            recipe.QualityScore,
            recipe.QualityGrade,
            [.. recipe.Steps.Select(step => ToStepModel(step, recipe.IsOwnedByCurrentUser))],
            isFavorite,
            favoriteRecipeId) {
            ServingRevision = recipe.ServingRevision,
            LanguageConfirmed = recipe.LanguageConfirmed,
            CookedWeightGrams = recipe.CookedWeightGrams,
            Language = recipe.Language,
            MissingIngredientCount = recipe.MissingIngredientCount,
            UnknownNutrients = ProductNutrientFields.Format(recipe.UnknownNutrients),
            Images = recipe.Images.Select(image => new RecipeImageModel(image.ImageAssetId, image.ImageUrl)).ToList(),
        };
        // A summary has a serving revision for use in other meals and recipes, never an editor revision.
        return recipe.IsPickerSummary ? model : model.WithEditRevision();
    }

    private static RecipeStepModel ToStepModel(RecipeOverviewStepReadItem step, bool isOwner) =>
        new(
            step.Id,
            step.StepNumber,
            step.Title,
            step.Instruction,
            step.ImageUrl,
            step.ImageAssetId,
            [.. step.Ingredients.Select(item => ToIngredientModel(item, isOwner))]) {
            Images = step.Images.Select(image => new RecipeImageModel(image.ImageAssetId, image.ImageUrl)).ToList(),
        };

    private static RecipeIngredientModel ToIngredientModel(RecipeOverviewIngredientReadItem ingredient, bool isOwner) {
        // A public text description can seed a new recipe without restoring a redacted reference.
        // Keep the owner's edit projection unchanged, including missing references.
        if (!isOwner && (!ingredient.ProductIsAccessible || !ingredient.NestedRecipeIsAccessible)) {
            return new RecipeIngredientModel(
                ingredient.Id, ingredient.Amount, ProductId: null, ProductName: null, ProductBaseUnit: null,
                ProductBaseAmount: null, ProductCaloriesPerBase: null, ProductProteinsPerBase: null,
                ProductFatsPerBase: null, ProductCarbsPerBase: null, ProductFiberPerBase: null, ProductAlcoholPerBase: null,
                NestedRecipeId: null, NestedRecipeName: null, NestedRecipeServings: null, NestedRecipeTotalCalories: null,
                NestedRecipeTotalProteins: null, NestedRecipeTotalFats: null, NestedRecipeTotalCarbs: null,
                NestedRecipeTotalFiber: null, NestedRecipeTotalAlcohol: null) {
                TextName = ingredient.PublicName,
                AmountText = ingredient.PublicName is null ? null : PublishedIngredientText.FormatAmount(ingredient.Amount, ingredient.PublicUnit),
            };
        }

        return new RecipeIngredientModel(
            ingredient.Id,
            ingredient.Amount,
            ingredient.ProductId,
            ingredient.ProductName,
            ingredient.ProductBaseUnit,
            ingredient.ProductBaseAmount,
            ingredient.ProductCaloriesPerBase,
            ingredient.ProductProteinsPerBase,
            ingredient.ProductFatsPerBase,
            ingredient.ProductCarbsPerBase,
            ingredient.ProductFiberPerBase,
            ingredient.ProductAlcoholPerBase,
            ingredient.NestedRecipeId,
            ingredient.NestedRecipeName,
            ingredient.NestedRecipeServings,
            ingredient.NestedRecipeTotalCalories,
            ingredient.NestedRecipeTotalProteins,
            ingredient.NestedRecipeTotalFats,
            ingredient.NestedRecipeTotalCarbs,
            ingredient.NestedRecipeTotalFiber,
            ingredient.NestedRecipeTotalAlcohol) {
            NestedRecipeRevision = ingredient.NestedRecipeRevision,
            ProductMeasurementRevision = ingredient.ProductMeasurementRevision,
            UnknownNutrients = ProductNutrientFields.Format(ingredient.UnknownNutrients),
            TextName = ingredient.TextName,
            AmountText = ingredient.AmountText,
            NestedRecipeMissingIngredientCount = ingredient.NestedRecipeMissingIngredientCount,
        };
    }
}
