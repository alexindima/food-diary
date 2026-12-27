using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Images.Service.Contracts.Common;

public interface IImageAssetCleanupService {
    async Task DeleteUnusedAsync(IReadOnlyCollection<ImageAssetId> ids, CancellationToken cancellationToken = default) {
        foreach (ImageAssetId id in ids.Distinct()) {
            await DeleteIfUnusedAsync(id, cancellationToken);
        }
    }

    Task<DeleteImageAssetResult> DeleteIfUnusedAsync(ImageAssetId assetId, CancellationToken cancellationToken = default);
}
