using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Entities;

namespace FoodDiary.Modules.Recipes.Application.Commands.CreateRecipe;

internal static class RecipeCreateFactory {
    public static Recipe Create(CreateRecipeCommand command, CreateRecipeValues values) =>
        Recipe.Create(
            values.UserId,
            command.Name,
            command.Servings,
            command.Description,
            command.Comment,
            command.Category,
            values.ImageAsset?.Url ?? command.ImageUrl,
            values.ImageAssetId,
            command.PrepTime,
            command.CookTime,
            values.Visibility, importId: command.CatalogImportId is { } id ? new RecipeId(id) : null,
            cookedWeightGrams: command.CookedWeightGrams);
}
