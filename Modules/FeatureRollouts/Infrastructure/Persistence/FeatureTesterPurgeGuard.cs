using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.FeatureRollouts.Infrastructure.Persistence;

internal sealed class FeatureTesterPurgeGuard(FeatureRolloutsDbContext context, IModuleTransactionCoordinator coordinator) : IUserPurgeGuard {
    public async Task<bool> CanPurgeAsync(UserId userId, CancellationToken cancellationToken) {
        // Serialize the final FK cascade with membership edits, before locking the user row.
        await context.Database.UseTransactionAsync(coordinator.CurrentTransaction, cancellationToken);
        await FeatureRolloutWriter.LockTesterAsync(context, userId.Value, cancellationToken);
        return true;
    }
}
