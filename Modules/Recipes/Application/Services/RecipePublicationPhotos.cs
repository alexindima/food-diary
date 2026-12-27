using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Images.Service.Contracts.Models;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;
using FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Recipes.Application.Services;

internal static class RecipePublicationPhotos {
    public static async Task<Result> EnsurePrivateUploadsAsync(
        RecipeModerationContent content,
        UserId ownerId,
        IImageAssetAccessService imageAccess,
        IReadOnlySet<Guid>? retained,
        CancellationToken cancellationToken) {
        ImageAssetId[] ids = [.. AssetIds(content).Select(id => (ImageAssetId)id)];
        if (ids.Length == 0) {
            return Result.Success();
        }
        // Recheck all published assets in a fresh read, independent of draft validation.
        IImageAssetAccessService admission = await imageAccess.PrepareBatchAsync(ids, ownerId, cancellationToken);
        foreach (ImageAssetId id in ids) {
            Result<ImageAssetReadModel?> image = await admission.ResolveOptionalAsync(id, ownerId, cancellationToken);
            if (image.IsFailure) {
                return Result.Failure(image.Error);
            }
            if (image.Value is null || (!image.Value.IsPrivate && retained?.Contains(id.Value) != true)) {
                return Result.Failure(RecipeErrors.PublicationImageRequiresPrivateUpload);
            }
        }

        return Result.Success();
    }

    public static async Task<IReadOnlySet<Guid>> GetRetainedAssetsAsync(
        Recipe recipe, RecipePublicationDraft? previous, RecipeModerationContent proposed,
        IRecipePublicationQueue queue, CancellationToken cancellationToken) {
        var retained = new HashSet<Guid>();
        if (recipe.Visibility == Visibility.Public) {
            retained.UnionWith(AssetIds(RecipePublicationDraft.BuildContent(recipe)));
        }
        if (previous is not null) {
            UpdateRecipeCommand change = previous.Change;
            AddIds(retained, change.ImageAssetId, change.ImageAssetIds);
            foreach (RecipeStepInput step in change.Steps ?? []) {
                AddIds(retained, step.ImageAssetId, step.ImageAssetIds);
            }
        }

        Guid[] candidateIds = [.. AssetIds(proposed).Except(retained)];
        if (recipe.Visibility == Visibility.Private && candidateIds.Length > 0) {
            retained.UnionWith(await queue.GetPublishedImageIdsAsync(recipe.Id, recipe.UserId, candidateIds, cancellationToken));
        }

        return retained;
    }

    private static IEnumerable<Guid> AssetIds(RecipeModerationContent content) =>
        content.Images.Select(image => image.AssetId).OfType<Guid>().Distinct();

    private static void AddIds(HashSet<Guid> ids, Guid? coverId, IReadOnlyList<Guid>? galleryIds) {
        if (coverId is { } id) {
            ids.Add(id);
        }
        if (galleryIds is not null) {
            ids.UnionWith(galleryIds);
        }
    }
}
