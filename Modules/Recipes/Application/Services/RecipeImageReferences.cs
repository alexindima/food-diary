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

    public static HashSet<string> CollectManagedUrls(Recipe recipe) {
        var urls = new HashSet<string>(StringComparer.Ordinal);
        if (recipe.ImageAssetId.HasValue && recipe.ImageUrl is { } cover) {
            urls.Add(cover);
        }
        urls.UnionWith(recipe.Images.Select(image => image.ImageUrl));
        foreach (RecipeStep step in recipe.Steps) {
            if (step.ImageAssetId.HasValue && step.ImageUrl is { } url) {
                urls.Add(url);
            }
            urls.UnionWith(step.Images.Select(image => image.ImageUrl));
        }
        return urls;
    }

    // An editor can return an old gallery URL as a plain link on a different step.
    // Only remove exact matches whose managed reference no longer exists on this recipe.
    public static void ClearDetachedUrls(Recipe recipe, HashSet<string> previousUrls) {
        if (previousUrls.Count == 0) {
            return;
        }
        previousUrls.ExceptWith(CollectManagedUrls(recipe));
        if (recipe.ImageAssetId is null && recipe.ImageUrl is { } cover && previousUrls.Contains(cover)) {
            recipe.UpdateMedia(clearImageUrl: true);
        }
        foreach (RecipeStep step in recipe.Steps) {
            if (step.ImageAssetId is null && step.ImageUrl is { } url && previousUrls.Contains(url)) {
                step.Update(step.Instruction, step.Title);
            }
        }
    }
}
