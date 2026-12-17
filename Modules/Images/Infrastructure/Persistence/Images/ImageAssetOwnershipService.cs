using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Images.Infrastructure.Persistence.Images;

internal sealed class ImageAssetOwnershipService(ImagesDbContext context, IModuleTransactionCoordinator coordinator) : IImageAssetOwnershipService {
    public async Task ReassignAsync(IReadOnlyCollection<ImageAssetId> assetIds, UserId sourceUserId, UserId targetUserId, CancellationToken cancellationToken) {
        if (assetIds.Count == 0) { return; }
        await context.Database.UseTransactionAsync(
            coordinator.CurrentTransaction ?? throw new InvalidOperationException("Image reassignment requires a caller transaction."),
            cancellationToken);
        await context.LockOwnerAsync(sourceUserId, cancellationToken);
        await context.ImageAssets.Where(asset => asset.UserId == sourceUserId && assetIds.Contains(asset.Id))
            .ExecuteUpdateAsync(setters => setters.SetProperty(asset => asset.UserId, targetUserId), cancellationToken);
    }
}
