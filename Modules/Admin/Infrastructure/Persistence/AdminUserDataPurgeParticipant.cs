using FoodDiary.Persistence.Abstractions;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Admin.Infrastructure.Persistence;

internal sealed class AdminUserDataPurgeParticipant(AdminDbContext context, IModuleTransactionCoordinator coordinator) : IUserDataPurgeParticipant, IUserPurgeGuard {
    public int Order => 30;

    public async Task<bool> CanPurgeAsync(UserId userId, CancellationToken cancellationToken) {
        // Serialize the final FK cascade with membership edits, before locking the user row.
        await context.Database.UseTransactionAsync(coordinator.CurrentTransaction, cancellationToken);
        await FeatureRolloutWriter.LockTesterAsync(context, userId.Value, cancellationToken);
        return true;
    }

    public async Task PurgeAsync(UserId userId, UserId? reassignTarget, CancellationToken cancellationToken) {
        await context.Database.UseTransactionAsync(coordinator.CurrentTransaction, cancellationToken);
        await context.AdminImpersonationSessions.Where(item => item.ActorUserId == userId || item.TargetUserId == userId).ExecuteDeleteAsync(cancellationToken);
    }
}
