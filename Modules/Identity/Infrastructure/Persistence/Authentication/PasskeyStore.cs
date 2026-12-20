using System.Linq.Expressions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Common;
using FoodDiary.Modules.Identity.PersistenceModel.Authentication;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Identity.Infrastructure.Persistence.Authentication;

public sealed class PasskeyStore(
    IdentityDbContext context,
    TimeProvider timeProvider,
    Func<CancellationToken, Task> synchronizeTransactionAsync) : IPasskeyStore {
    private static readonly Expression<Func<UserPasskey, StoredPasskey>> Projection =
        key => new StoredPasskey(key.Id, key.UserId, key.CredentialId, key.PublicKey,
            key.SignatureCounter, key.Name, key.CreatedAtUtc, key.LastUsedAtUtc);

    public async Task<bool> TryLockSessionAsync(UserId userId, Guid sessionId, CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        if (context.Database.CurrentTransaction is null) {
            throw new InvalidOperationException("A passkey change requires the caller's active transaction.");
        }

        // Serialize the final proof check and key mutation with logout and session revocation.
        DateTime now = timeProvider.GetUtcNow().UtcDateTime;
        return await context.Database.SqlQuery<int>($"""
            SELECT 1 AS "Value" FROM "UserRefreshTokenSessions"
            WHERE "Id" = {sessionId} AND "UserId" = {userId.Value}
                AND "RevokedAtUtc" IS NULL AND "ExpiresAtUtc" > {now}
                AND "BrowserSecurityVersion" IS NOT NULL AND "AdminAccessExpiresAtUtc" IS NULL
            FOR UPDATE
            """).SingleOrDefaultAsync(cancellationToken) == 1;
    }

    public async Task<StoredPasskey?> GetByCredentialIdAsync(string credentialId, CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        return await context.UserPasskeys.AsNoTracking().Where(key => key.CredentialId == credentialId)
            .Select(Projection).SingleOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<StoredPasskey>> ListAsync(UserId userId, CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        return await context.UserPasskeys.AsNoTracking().Where(key => key.UserId == userId)
            .OrderByDescending(key => key.CreatedAtUtc).ThenBy(key => key.Id)
            .Take(UserPasskey.MaxPerUser).Select(Projection).ToArrayAsync(cancellationToken);
    }

    public async Task<bool> TryAddAsync(StoredPasskey key, CancellationToken cancellationToken) {
        ArgumentNullException.ThrowIfNull(key);
        await synchronizeTransactionAsync(cancellationToken);
        // Unique slots enforce the account limit even when two enrollment ceremonies finish together.
        int inserted = await context.Database.ExecuteSqlAsync($"""
            INSERT INTO "UserPasskeys" ("Id", "UserId", "Slot", "CredentialId", "PublicKey", "SignatureCounter", "Name", "CreatedAtUtc")
            SELECT {key.Id}, {key.UserId.Value}, slot, {key.CredentialId}, {key.PublicKey}, {(long)key.SignatureCounter}, {key.Name}, {key.CreatedAtUtc}
            FROM generate_series(1, {UserPasskey.MaxPerUser}) AS slots(slot)
            WHERE NOT EXISTS (
                SELECT 1 FROM "UserPasskeys" AS existing
                WHERE existing."UserId" = {key.UserId.Value} AND existing."Slot" = slot
            )
            ORDER BY slot LIMIT 1
            ON CONFLICT DO NOTHING
            """, cancellationToken);
        return inserted == 1;
    }

    public async Task<bool> TryRemoveAsync(UserId userId, Guid id, CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        return await context.UserPasskeys.AsNoTracking().Where(key => key.UserId == userId && key.Id == id)
            .ExecuteDeleteAsync(cancellationToken) == 1;
    }

    public async Task<bool> TryUpdateUsageAsync(
        StoredPasskey key, uint newCounter, DateTime nowUtc, CancellationToken cancellationToken) {
        ArgumentNullException.ThrowIfNull(key);
        if (key.SignatureCounter != 0 && newCounter <= key.SignatureCounter) {
            return false;
        }
        await synchronizeTransactionAsync(cancellationToken);
        return await context.UserPasskeys.AsNoTracking().Where(row =>
                row.Id == key.Id && row.UserId == key.UserId && row.CredentialId == key.CredentialId &&
                row.SignatureCounter == key.SignatureCounter)
            .ExecuteUpdateAsync(update => update
                .SetProperty(row => row.SignatureCounter, newCounter)
                .SetProperty(row => row.LastUsedAtUtc, row => row.LastUsedAtUtc > nowUtc ? row.LastUsedAtUtc : nowUtc),
                cancellationToken) == 1;
    }

    public async Task CreateChallengeAsync(Guid id, DateTime expiresAtUtc, CancellationToken cancellationToken) {
        DateTime now = timeProvider.GetUtcNow().UtcDateTime;
        if (id == Guid.Empty || expiresAtUtc.Kind != DateTimeKind.Utc || expiresAtUtc <= now) {
            throw new ArgumentException("A challenge must have an identifier and a future UTC expiry.", nameof(expiresAtUtc));
        }
        await synchronizeTransactionAsync(cancellationToken);
        await context.PasskeyChallenges.AsNoTracking().Where(challenge => challenge.ExpiresAtUtc <= now)
            .OrderBy(challenge => challenge.ExpiresAtUtc).ThenBy(challenge => challenge.Id)
            .Take(32).ExecuteDeleteAsync(cancellationToken);
        await context.Database.ExecuteSqlAsync(
            $"INSERT INTO \"PasskeyChallenges\" (\"Id\", \"ExpiresAtUtc\") VALUES ({id}, {expiresAtUtc})", cancellationToken);
    }

    public async Task<bool> TryConsumeChallengeAsync(Guid id, DateTime nowUtc, CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        return await context.PasskeyChallenges.AsNoTracking().Where(challenge => challenge.Id == id && challenge.ExpiresAtUtc > nowUtc)
            .ExecuteDeleteAsync(cancellationToken) == 1;
    }
}
