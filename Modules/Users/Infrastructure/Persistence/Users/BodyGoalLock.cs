using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Users.Infrastructure.Persistence.Users;

internal sealed class BodyGoalLock(UsersDbContext context, IModuleTransactionCoordinator coordinator) : IBodyGoalLock {
    public async Task LockBodyGoalsAsync(UserId userId, CancellationToken cancellationToken) {
        await context.Database.UseTransactionAsync(
            coordinator.CurrentTransaction ?? throw new InvalidOperationException("Body goal changes require a caller transaction."),
            cancellationToken);
        // Both sides can start with empty goal and measurement tables. The owner row always exists.
        _ = await context.Database.SqlQuery<Guid>($"""
            SELECT "Id" AS "Value" FROM "Users" WHERE "Id" = {userId.Value} FOR NO KEY UPDATE
            """).ToArrayAsync(cancellationToken);
    }
}
