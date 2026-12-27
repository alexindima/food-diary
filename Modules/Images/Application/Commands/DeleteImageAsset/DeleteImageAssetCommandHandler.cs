using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Images.Application.Commands.DeleteImageAsset;

public sealed class DeleteImageAssetCommandHandler(
    IOwnedImageAssetCleanupService cleanupService) : ICommandHandler<DeleteImageAssetCommand, Result> {
    public async Task<Result> Handle(DeleteImageAssetCommand request, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = UserIdParser.Parse(
            request.UserId,
            ImageErrors.InvalidData("UserId is required."));
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure(userIdResult);
        }

        Result<ImageAssetId> assetIdResult = ImageAssetIdParser.ParseRequired(
            request.AssetId,
            ImageErrors.InvalidData("AssetId is required."));
        if (assetIdResult.IsFailure) {
            return Result.Failure(assetIdResult.Error);
        }

        DeleteImageAssetResult cleanupResult = await cleanupService.DeleteOwnedIfUnusedAsync(
            assetIdResult.Value, userIdResult.Value, cancellationToken);
        if (cleanupResult.Deleted) {
            return Result.Success();
        }

        return cleanupResult.ErrorCode switch {
            "invalid" => Result.Failure(ImageErrors.InvalidData("AssetId is required.")),
            "not_found" => Result.Failure(ImageErrors.NotFound(request.AssetId)),
            "in_use" => Result.Failure(ImageErrors.InUse()),
            "storage_error" => Result.Failure(ImageErrors.StorageError()),
            _ => Result.Failure(ImageErrors.InvalidData("Failed to delete image asset.")),
        };
    }
}
