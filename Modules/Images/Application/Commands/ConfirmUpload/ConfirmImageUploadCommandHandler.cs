using FoodDiary.Modules.Images.Domain.ValueObjects;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Images.Application.Commands.ConfirmUpload;

public sealed class ConfirmImageUploadCommandHandler(
    IImageAssetWriteRepository imageAssetRepository,
    IImageStorageService imageStorageService,
    IImageObjectDeletionOutbox deletionOutbox,
    IUnitOfWork unitOfWork,
    IImageConfirmationTransactionRunner transactionRunner) : ICommandHandler<ConfirmImageUploadCommand, Result<ConfirmImageUploadResult>> {
    public async Task<Result<ConfirmImageUploadResult>> Handle(
        ConfirmImageUploadCommand request,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = UserIdParser.Parse(request.UserId, ImageErrors.InvalidData("UserId is required."));
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<ConfirmImageUploadResult>(userIdResult);
        }

        Result<ImageAssetId> assetIdResult = ImageAssetIdParser.ParseRequired(
            request.AssetId,
            ImageErrors.InvalidData("AssetId is required."));
        if (assetIdResult.IsFailure) {
            return Result.Failure<ConfirmImageUploadResult>(assetIdResult.Error);
        }

        return await transactionRunner.WithStorageLeaseAsync(assetIdResult.Value, userIdResult.Value,
            token => ConfirmAsync(assetIdResult.Value, userIdResult.Value, token), cancellationToken);
    }

    private async Task<Result<ConfirmImageUploadResult>> ConfirmAsync(ImageAssetId assetId, UserId userId, CancellationToken cancellationToken) {
        ImageAsset? asset = await imageAssetRepository.GetOwnedByIdAsync(
            assetId,
            userId,
            cancellationToken);
        if (asset is null) {
            return Result.Failure<ConfirmImageUploadResult>(ImageErrors.NotFound(assetId.Value));
        }

        if (asset.IsConfirmed) {
            return Result.Success(new ConfirmImageUploadResult(asset.Id.Value, asset.Url));
        }

        ImageObjectValidationResult validation;
        var key = ObjectStorageKey.FromStoredValue(asset.ObjectKey);
        bool keepPrivate = asset.IsPrivate;
        try {
            validation = keepPrivate
                ? await imageStorageService.ConfirmPrivateUploadedObjectAsync(key, cancellationToken)
                : await imageStorageService.ConfirmUploadedObjectAsync(key, cancellationToken);
        } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
            throw;
        } catch (Exception) {
            return Result.Failure<ConfirmImageUploadResult>(ImageErrors.StorageError());
        }

        if (validation is not ImageObjectValidationResult.Valid) {
            return Result.Failure<ConfirmImageUploadResult>(ImageErrors.InvalidData(
                validation.Message ?? "Image upload has not completed or is invalid."));
        }

        return await transactionRunner.ExecuteSerializedAsync(assetId,
            token => SaveConfirmationAsync(assetId, userId, key, keepPrivate, token), cancellationToken);
    }

    private async Task<Result<ConfirmImageUploadResult>> SaveConfirmationAsync(
        ImageAssetId assetId, UserId userId, ObjectStorageKey key, bool keepPrivate, CancellationToken cancellationToken) {
        ImageAsset? asset = await imageAssetRepository.GetOwnedForUpdateAsync(assetId, userId, cancellationToken);
        if (asset is null || !string.Equals(asset.ObjectKey, key.Value, StringComparison.Ordinal) || asset.IsPrivate != keepPrivate) {
            return Result.Failure<ConfirmImageUploadResult>(ImageErrors.NotFound(assetId.Value));
        }
        if (!asset.IsConfirmed) {
            asset.Confirm();
            await deletionOutbox.EnqueueAsync(key, isConfirmed: false, cancellationToken);
            await unitOfWork.SaveChangesAsync(cancellationToken);
            // Never delete the published object on persistence failure: commit may have succeeded.
            // Pending assets are reclaimed by orphan cleanup, which handles both buckets.
        }

        return Result.Success(new ConfirmImageUploadResult(asset.Id.Value, asset.Url));
    }
}
