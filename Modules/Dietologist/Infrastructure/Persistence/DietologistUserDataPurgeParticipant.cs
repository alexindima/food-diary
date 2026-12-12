using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Persistence.Abstractions;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Dietologist.Infrastructure.Persistence;

internal sealed class DietologistUserDataPurgeParticipant(
    DietologistDbContext context, IModuleTransactionCoordinator coordinator, TimeProvider timeProvider) : IUserDataPurgeParticipant {
    public int Order => 40;

    public async Task PurgeAsync(UserId userId, UserId? reassignTarget, CancellationToken cancellationToken) {
        await context.Database.UseTransactionAsync(coordinator.CurrentTransaction, cancellationToken);
        // The optional FK is cleared when Users deletes the specialist. Keep a closed history record.
        DateTime now = timeProvider.GetUtcNow().UtcDateTime;
        await context.DietologistInvitations
            .Where(i => i.DietologistUserId == userId && i.Status == DietologistInvitationStatus.Accepted)
            .ExecuteUpdateAsync(set => set.SetProperty(i => i.Status, DietologistInvitationStatus.Revoked)
                .SetProperty(i => i.RevokedAtUtc, now).SetProperty(i => i.ModifiedOnUtc, now), cancellationToken);
        await context.ClientTasks.Where(item => item.ClientUserId == userId || item.DietologistUserId == userId).ExecuteDeleteAsync(cancellationToken);
    }
}
