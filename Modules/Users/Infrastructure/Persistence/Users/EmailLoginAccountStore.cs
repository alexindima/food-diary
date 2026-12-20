using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Users.Infrastructure.Persistence.Users;

internal sealed class EmailLoginAccountStore(UsersDbContext context, IModuleTransactionCoordinator coordinator)
    : IEmailLoginAccountStore {
    public async Task<EmailLoginAccount?> FindAsync(string email, CancellationToken cancellationToken) {
        if (context.Database.IsRelational()) {
            await context.Database.UseTransactionAsync(coordinator.CurrentTransaction, cancellationToken);
        }
        // An ineligible account still reserves its address and must not be treated as a new registration.
        return await context.Users.AsNoTracking()
            .Where(user => user.Email == email)
            .Select(user => new EmailLoginAccount(
                user.Id, user.Preferences.Language, user.SecurityVersion, user.IsActive, user.DeletedAt != null,
                user.IsEmailConfirmed, user.MustChangePassword,
                user.UserRoles.Any(role => role.Role.Name == RoleNames.Admin || role.Role.Name == RoleNames.Owner)))
            .SingleOrDefaultAsync(cancellationToken);
    }

    public async Task LockAsync(UserId userId, CancellationToken cancellationToken) {
        await context.Database.UseTransactionAsync(
            coordinator.CurrentTransaction ?? throw new InvalidOperationException("Email sign-in requires a caller transaction."),
            cancellationToken);
        _ = await context.Database.SqlQuery<Guid>($"""
            SELECT "Id" AS "Value" FROM "Users" WHERE "Id" = {userId.Value} FOR UPDATE
            """).ToArrayAsync(cancellationToken);
    }
}
