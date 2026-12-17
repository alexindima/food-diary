using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Images.Domain.ValueObjects;
using FoodDiary.Persistence.Abstractions;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Images.Infrastructure.Persistence;

internal sealed class ImagesUserDataPurgeParticipant(
    ImagesDbContext context,
    IModuleTransactionCoordinator coordinator,
    IImageObjectDeletionOutbox imageObjectDeletionOutbox) : IUserDataPurgeParticipant, ITelegramDiaryContentTransfer {
    public int Order => 135;

    public async Task TransferAsync(UserId sourceId, UserId targetId, CancellationToken cancellationToken) {
        await context.Database.UseTransactionAsync(
            coordinator.CurrentTransaction ?? throw new InvalidOperationException("Image transfer requires a caller transaction."),
            cancellationToken);
        // Wait for prior storage transitions and exclude new ones until ownership commits.
        await context.LockOwnerAsync(sourceId, cancellationToken);
        List<ImageAsset> pending = await context.ImageAssets.FromSql($"""
            SELECT * FROM "ImageAssets"
            WHERE "UserId" = {sourceId.Value} AND NOT "IsConfirmed"
            ORDER BY "Id" FOR UPDATE
            """).ToListAsync(cancellationToken);
        foreach (ImageAsset asset in pending) {
            await imageObjectDeletionOutbox.EnqueueAssetObjectsAsync(
                ObjectStorageKey.FromStoredValue(asset.ObjectKey), asset.IsConfirmed, asset.IsPrivate, cancellationToken);
        }
        context.ImageAssets.RemoveRange(pending);

        await context.ImageAssets.Where(item => item.UserId == sourceId && item.IsConfirmed)
            .ExecuteUpdateAsync(setters => setters.SetProperty(item => item.UserId, targetId), cancellationToken);
    }

    public async Task PurgeAsync(UserId userId, UserId? reassignTarget, CancellationToken cancellationToken) {
        await context.Database.UseTransactionAsync(coordinator.CurrentTransaction, cancellationToken);
        await context.LockOwnerAsync(userId, cancellationToken);
        var deletedImages = await context.ImageAssets
            .Where(asset => asset.UserId == userId)
            .Select(asset => new { asset.ObjectKey, asset.IsConfirmed, asset.IsPrivate })
            .ToListAsync(cancellationToken);

        foreach (var image in deletedImages.Distinct()) {
            await imageObjectDeletionOutbox.EnqueueAssetObjectsAsync(
                ObjectStorageKey.FromStoredValue(image.ObjectKey), image.IsConfirmed, image.IsPrivate, cancellationToken);
        }

        await context.ImageAssets
            .Where(asset => asset.UserId == userId)
            .ExecuteDeleteAsync(cancellationToken);
    }
}
