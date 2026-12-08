using FoodDiary.Mediator;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Modules.Images.Application.Commands.ConfirmUpload;
using FoodDiary.Modules.Images.Application.Commands.GetUploadUrl;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Images.Domain.ValueObjects;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Images.Application.Services;

internal sealed class PrivateImageUploadService(
    ISender sender, IImageAssetReadRepository assets, IImageStorageService storage) : IPrivateImageUploadService {
    public async Task<Result<ImageAssetId>> UploadAsync(
        Guid ownerId, byte[] bytes, string contentType, CancellationToken cancellationToken) {
        Result<GetImageUploadUrlResult> pending = await sender.Send(
            new GetImageUploadUrlCommand(ownerId, "plugin-image", contentType, bytes.LongLength, KeepPrivate: true), cancellationToken);
        if (pending.IsFailure) {
            return Result.Failure<ImageAssetId>(pending.Error);
        }

        ImageAssetId assetId = new(pending.Value.AssetId);
        ImageAsset? asset = await assets.GetOwnedByIdAsync(assetId, new UserId(ownerId), cancellationToken);
        if (asset is null) {
            return Result.Failure<ImageAssetId>(ImageErrors.NotFound(assetId.Value));
        }
        try {
            await storage.WriteStagedObjectAsync(
                ObjectStorageKey.FromStoredValue(asset.ObjectKey), contentType, bytes, cancellationToken);
        } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
            throw;
        } catch (Exception) {
            // The pending asset is retained so orphan cleanup can reclaim the staged object.
            return Result.Failure<ImageAssetId>(ImageErrors.StorageError());
        }

        Result<ConfirmImageUploadResult> confirmation = await sender.Send(
            new ConfirmImageUploadCommand(ownerId, assetId.Value), cancellationToken);
        return confirmation.IsSuccess ? Result.Success(assetId) : Result.Failure<ImageAssetId>(confirmation.Error);
    }
}
