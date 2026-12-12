using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Images.Application.Abstractions.Common;

public interface IOwnedImageAssetCleanupService {
    Task<DeleteImageAssetResult> DeleteOwnedIfUnusedAsync(
        ImageAssetId assetId, UserId ownerId, CancellationToken cancellationToken = default);
}
