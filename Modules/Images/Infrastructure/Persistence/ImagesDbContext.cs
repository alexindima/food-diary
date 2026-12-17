using FoodDiary.Modules.Images.PersistenceModel;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Images.PersistenceModel.Images;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Images.Infrastructure.Persistence;

public sealed class ImagesDbContext(DbContextOptions<ImagesDbContext> options) : DbContext(options) {
    public DbSet<ImageAsset> ImageAssets => Set<ImageAsset>();
    public DbSet<ImageObjectDeletionOutboxMessage> ImageObjectDeletionOutbox => Set<ImageObjectDeletionOutboxMessage>();

    internal static string AssetLockKey(ImageAssetId assetId) => $"image-confirmation:{assetId.Value:N}";
    internal static string OwnerLockKey(UserId ownerId) => $"image-owner:{ownerId.Value:N}";

    internal Task LockOwnerAsync(UserId ownerId, CancellationToken cancellationToken) =>
        LockForMutationAsync(OwnerLockKey(ownerId), cancellationToken);

    private Task LockForMutationAsync(string key, CancellationToken cancellationToken) {
        if (Database.CurrentTransaction is null) {
            throw new InvalidOperationException("Image deletion and ownership changes require a caller transaction.");
        }
        return Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", cancellationToken);
    }

    public override async Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default) {
        if (Database.IsRelational()) {
            // The ordinary cleanup port stages deletes before the caller starts its transaction.
            // Fence them here so deletion messages cannot become visible before the last PUT.
            foreach (ImageAssetId id in ChangeTracker.Entries<ImageAsset>()
                         .Where(entry => entry.State == EntityState.Deleted)
                         .Select(entry => entry.Entity.Id).OrderBy(id => id.Value)) {
                await LockForMutationAsync(AssetLockKey(id), cancellationToken);
            }
        }
        return await base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }

    protected override void OnModelCreating(ModelBuilder modelBuilder) {
        modelBuilder.ApplyImagesPersistenceModel();
    }
}
