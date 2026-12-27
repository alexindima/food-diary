using FoodDiary.Modules.Images.Application.Abstractions.Models;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Service.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Images.Application.Services;

public sealed class ImageAssetAccessService(
    IImageAssetReadRepository imageAssetRepository) : IImageAssetAccessService {
    public async Task<Result<ImageAssetReadModel?>> ResolveOptionalAsync(
        ImageAssetId? assetId,
        UserId userId,
        CancellationToken cancellationToken = default) {
        if (!assetId.HasValue) {
            return Result.Success<ImageAssetReadModel?>(value: null);
        }

        ImageAsset? asset = await imageAssetRepository.GetOwnedByIdAsync(assetId.Value, userId, cancellationToken);
        return Resolve(assetId.Value, asset is null
            ? null
            : new ImageAssetAccessRow(asset.Id, asset.Url, asset.IsPrivate, asset.IsConfirmed));
    }

    public async Task<IImageAssetAccessService> PrepareBatchAsync(
        IReadOnlyCollection<ImageAssetId> ids, UserId userId, CancellationToken cancellationToken = default) {
        IReadOnlyList<ImageAssetAccessRow> rows = await imageAssetRepository.GetOwnedAccessRowsAsync(
            [.. ids.Distinct()], userId, cancellationToken);
        return new PreparedAccess(userId, rows.ToDictionary(asset => asset.Id));
    }

    private sealed class PreparedAccess(
        UserId owner, IReadOnlyDictionary<ImageAssetId, ImageAssetAccessRow> assets) : IImageAssetAccessService {
        public Task<Result<ImageAssetReadModel?>> ResolveOptionalAsync(
            ImageAssetId? assetId, UserId userId, CancellationToken cancellationToken = default) {
            cancellationToken.ThrowIfCancellationRequested();
            return Task.FromResult(assetId is { } id
                ? Resolve(id, userId == owner ? assets.GetValueOrDefault(id) : null)
                : Result.Success<ImageAssetReadModel?>(value: null));
        }
    }

    private static Result<ImageAssetReadModel?> Resolve(ImageAssetId assetId, ImageAssetAccessRow? asset) {
        if (asset is null) {
            return Result.Failure<ImageAssetReadModel?>(ImageErrors.NotFound(assetId.Value));
        }

        if (!asset.IsConfirmed) {
            return Result.Failure<ImageAssetReadModel?>(ImageErrors.InvalidData(
                "Image upload has not been confirmed."));
        }

        return Result.Success<ImageAssetReadModel?>(new ImageAssetReadModel(asset.Id, asset.Url, asset.IsPrivate));
    }
}
