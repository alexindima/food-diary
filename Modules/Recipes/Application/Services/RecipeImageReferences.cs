using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Entities;

namespace FoodDiary.Modules.Recipes.Application.Services;

internal static class RecipeImageReferences {
    public static HashSet<ImageAssetId> Collect(Recipe recipe) {
        var ids = new HashSet<ImageAssetId>();
        AddImages(ids, recipe.ImageAssetId, recipe.Images);
        foreach (RecipeStep step in recipe.Steps) {
            AddImages(ids, step.ImageAssetId, step.Images);
        }
        return ids;
    }

    private static void AddImages(HashSet<ImageAssetId> ids, ImageAssetId? cover, IEnumerable<RecipeImage> gallery) {
        if (cover is { } id) {
            ids.Add(id);
        }
        ids.UnionWith(gallery.Select(image => image.ImageAssetId));
    }
}
