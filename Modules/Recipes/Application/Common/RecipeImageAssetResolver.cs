using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Results;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Common;

internal static class RecipeImageAssetResolver {
    public static Task<IImageAssetAccessService> PrepareAsync(
        IImageAssetAccessService service, UserId owner, Guid? cover, IReadOnlyList<Guid>? gallery,
        IReadOnlyList<RecipeStepInput>? steps, CancellationToken cancellationToken) {
        var ids = new HashSet<ImageAssetId>();
        Add(cover, gallery);
        foreach (RecipeStepInput step in steps ?? []) {
            Add(step.ImageAssetId, step.ImageAssetIds);
        }
        // Keep validation and error ordering at each original use site.
        return ids.Count == 0 ? Task.FromResult(service) : service.PrepareBatchAsync(ids, owner, cancellationToken);

        void Add(Guid? id, IReadOnlyList<Guid>? images) {
            if (id.HasValue && id.Value != Guid.Empty) {
                ids.Add((ImageAssetId)id.Value);
            }
            if (images is { Count: <= 5 }) {
                foreach (Guid image in images) {
                    if (image != Guid.Empty) {
                        ids.Add((ImageAssetId)image);
                    }
                }
            }
        }
    }

    public static async Task<Result<IReadOnlyList<RecipeImage>?>> ResolveGalleryAsync(
        IReadOnlyList<Guid>? ids, UserId userId, IImageAssetAccessService service, CancellationToken cancellationToken) {
        if (ids is null) { return Result.Success<IReadOnlyList<RecipeImage>?>(value: null); }
        if (ids.Count > 5 || ids.Any(id => id == Guid.Empty) || ids.Distinct().Count() != ids.Count) {
            return Result.Failure<IReadOnlyList<RecipeImage>?>(Errors.Validation.Invalid("ImageAssetIds", "Provide up to five distinct image IDs."));
        }
        List<RecipeImage> images = [];
        foreach (Guid id in ids) {
            Result<ImageAssetResolution> resolved = await ImageAssetResolver.ResolveOptionalAsync(id, "ImageAssetIds", userId, service, cancellationToken);
            if (resolved.IsFailure) { return Result.Failure<IReadOnlyList<RecipeImage>?>(resolved.Error); }
            images.Add(new RecipeImage(resolved.Value.ImageAssetId!.Value, resolved.Value.ImageAsset!.Url, images.Count));
        }
        return Result.Success<IReadOnlyList<RecipeImage>?>(images);
    }
}
