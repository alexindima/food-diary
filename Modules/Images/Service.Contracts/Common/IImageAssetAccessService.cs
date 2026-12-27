using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Modules.Images.Service.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Images.Service.Contracts.Common;

public interface IImageAssetAccessService {
    // The returned reader is valid for this owner and this validation phase only.
    Task<IImageAssetAccessService> PrepareBatchAsync(
        IReadOnlyCollection<ImageAssetId> ids, UserId userId, CancellationToken cancellationToken = default) =>
        Task.FromResult(this);

    Task<Result<ImageAssetReadModel?>> ResolveOptionalAsync(
        ImageAssetId? assetId,
        UserId userId,
        CancellationToken cancellationToken = default);
}
