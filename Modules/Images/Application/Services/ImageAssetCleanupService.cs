using FoodDiary.Modules.Images.Domain.ValueObjects;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Images.Application.Services;

public sealed class ImageAssetCleanupService(
    IImageAssetWriteRepository imageAssetRepository,
    IImageObjectDeletionOutbox imageObjectDeletionOutbox) : IImageAssetCleanupService, IOwnedImageAssetCleanupService {
    public async Task<DeleteImageAssetResult> DeleteOwnedIfUnusedAsync(
        ImageAssetId assetId, UserId ownerId, CancellationToken cancellationToken = default) {
        // Keep the authorized owner on the entity EF will delete. UserId is a concurrency token.
        ImageAsset? asset = await imageAssetRepository.GetOwnedByIdAsync(assetId, ownerId, cancellationToken);
        return await DeleteIfUnusedAsync(asset, cancellationToken);
    }

    public async Task<DeleteImageAssetResult> DeleteIfUnusedAsync(ImageAssetId assetId, CancellationToken cancellationToken = default) {
        if (assetId == ImageAssetId.Empty) {
            return new DeleteImageAssetResult.Refused("invalid");
        }

        ImageAsset? asset = await imageAssetRepository.GetByIdAsync(assetId, cancellationToken);
        return await DeleteIfUnusedAsync(asset, cancellationToken);
    }

    public async Task DeleteUnusedAsync(IReadOnlyCollection<ImageAssetId> ids, CancellationToken cancellationToken = default) {
        ImageAssetId[] candidates = [.. ids.Where(id => id != ImageAssetId.Empty).Distinct()];
        if (candidates.Length == 0) {
            return;
        }

        // The caller has flushed detached references. Keep the original owner concurrency tokens
        // and let ImagesDbContext acquire its ordered asset locks at the coordinated save.
        IReadOnlyList<ImageAsset> assets = await imageAssetRepository.GetByIdsAsync(candidates, cancellationToken);
        IReadOnlySet<ImageAssetId> inUse = await imageAssetRepository.GetInUseIdsAsync(candidates, cancellationToken);
        foreach (ImageAsset asset in assets) {
            if (!inUse.Contains(asset.Id)) {
                await StageDeleteAsync(asset, cancellationToken);
            }
        }
    }

    private async Task<DeleteImageAssetResult> DeleteIfUnusedAsync(ImageAsset? asset, CancellationToken cancellationToken) {
        if (asset is null) {
            return new DeleteImageAssetResult.Refused("not_found");
        }

        bool inUse = await imageAssetRepository.IsAssetInUseAsync(asset.Id, cancellationToken);
        if (inUse) {
            return new DeleteImageAssetResult.Refused("in_use");
        }

        await StageDeleteAsync(asset, cancellationToken);
        return DeleteImageAssetResult.Success;
    }

    private async Task StageDeleteAsync(ImageAsset asset, CancellationToken cancellationToken) {
        await imageObjectDeletionOutbox.EnqueueAssetObjectsAsync(
            ObjectStorageKey.FromStoredValue(asset.ObjectKey), asset.IsConfirmed, asset.IsPrivate, cancellationToken);
        await imageAssetRepository.DeleteAsync(asset, cancellationToken);
    }
}
