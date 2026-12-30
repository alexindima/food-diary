using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Recipes.Domain.Entities;

namespace FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;

internal static class RecipeWeightPatch {
    // PATCH always includes the nutrition mode and, in manual mode, the original totals.
    // Match the entire request so clears, collection replacements and future fields fail closed.
    public static bool Matches(UpdateRecipeCommand command, Recipe recipe) {
        if (!HasWeight(command)) {
            return false;
        }
        bool auto = recipe.IsNutritionAutoCalculated;
        return command == new UpdateRecipeCommand(
            command.UserId, command.RecipeId,
            Name: null, Description: null, ClearDescription: false, Comment: null, ClearComment: false,
            Category: null, ClearCategory: false, ImageUrl: null, ClearImageUrl: false,
            ImageAssetId: null, ClearImageAssetId: false, PrepTime: null, CookTime: null, Servings: null,
            Visibility: null, CalculateNutritionAutomatically: auto,
            ManualCalories: auto ? null : recipe.ManualCalories ?? recipe.TotalCalories,
            ManualProteins: auto ? null : recipe.ManualProteins ?? recipe.TotalProteins,
            ManualFats: auto ? null : recipe.ManualFats ?? recipe.TotalFats,
            ManualCarbs: auto ? null : recipe.ManualCarbs ?? recipe.TotalCarbs,
            ManualFiber: auto ? null : recipe.ManualFiber ?? recipe.TotalFiber,
            ManualAlcohol: auto ? null : recipe.ManualAlcohol ?? recipe.TotalAlcohol,
            Steps: null) {
            ExpectedRevision = command.ExpectedRevision,
            CookedWeightGrams = command.CookedWeightGrams,
        };
    }

    // Moderation receives a complete proposal. Compare it again with the locked live recipe.
    public static bool MatchesProposal(Recipe recipe, RecipePublicationDraft original, UpdateRecipeCommand proposed) =>
        recipe.Visibility == Visibility.Public && HasWeight(proposed) &&
        original.HasSamePublicContent(proposed with {
            CookedWeightGrams = original.Change.CookedWeightGrams,
            ClearCookedWeightGrams = original.Change.ClearCookedWeightGrams,
        });

    private static bool HasWeight(UpdateRecipeCommand command) =>
        command.CookedWeightGrams.HasValue && Recipe.IsValidCookedWeight(command.CookedWeightGrams) &&
        !command.ClearCookedWeightGrams;
}
