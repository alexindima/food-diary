using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Npgsql;

namespace FoodDiary.Modules.Users.Infrastructure.Persistence.Users;

internal sealed class FacebookIdentityConflictInterceptor : SaveChangesInterceptor {
    public override void SaveChangesFailed(DbContextErrorEventData eventData) => Translate(eventData.Exception);

    public override Task SaveChangesFailedAsync(DbContextErrorEventData eventData, CancellationToken cancellationToken = default) {
        Translate(eventData.Exception);
        return Task.CompletedTask;
    }

    private static void Translate(Exception exception) {
        if (exception is not DbUpdateException { InnerException: PostgresException { SqlState: PostgresErrorCodes.UniqueViolation } postgres } update) {
            return;
        }
        if (string.Equals(postgres.ConstraintName, "IX_Users_FacebookAppId_FacebookSubject", StringComparison.Ordinal) ||
            (string.Equals(postgres.ConstraintName, "IX_Users_Email", StringComparison.Ordinal) && update.Entries.Any(entry =>
                entry.State == EntityState.Added && entry.Entity is User { FacebookSubject: not null }))) {
            throw new DbUpdateConcurrencyException("The Facebook account changed during sign-in. Start sign-in again.");
        }
    }
}
