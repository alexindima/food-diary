using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Domain.Entities.Users;
using FoodDiary.Modules.Identity.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Identity.Infrastructure.Persistence;
using FoodDiary.Modules.Identity.Infrastructure.Persistence.Authentication;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;

namespace FoodDiary.Modules.Identity.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class PasskeyStoreIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    private static readonly DateTime Now = new(2026, 12, 19, 12, 0, 0, DateTimeKind.Utc);

    [RequiresDockerFact]
    public async Task SessionLock_RequiresActiveOwnerBrowserAndSerializesWithRevocation() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("passkey-session@example.com", "hash");
        var other = User.Create("other-session@example.com", "hash");
        database.Users.AddRange(owner, other);
        UserRefreshTokenSession ordinary = Session(Now.AddMinutes(10));
        UserRefreshTokenSession admin = Session(Now.AddMinutes(10));
        UserRefreshTokenSession expired = Session(Now);
        UserRefreshTokenSession bearer = Session(Now.AddMinutes(10));
        admin.GrantAdminAccess(Now.AddMinutes(5));
        ordinary.ConvertToBrowserSession("ordinary", 1, Now, allowRenewal: true);
        admin.ConvertToBrowserSession("admin", 1, Now);
        expired.ConvertToBrowserSession("expired", 1, Now.AddMinutes(-1));
        database.UserRefreshTokenSessions.AddRange(ordinary, admin, expired, bearer);
        await database.SaveChangesAsync();
        await using IdentityDbContext context = IdentityContextTestFactory.Create(database.Database.GetConnectionString()!);
        PasskeyStore store = CreateStore(context);
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            store.TryLockSessionAsync(owner.Id, ordinary.Id.Value, CancellationToken.None));

        await using (IDbContextTransaction transaction = await context.Database.BeginTransactionAsync()) {
            Assert.False(await store.TryLockSessionAsync(other.Id, ordinary.Id.Value, CancellationToken.None));
            Assert.False(await store.TryLockSessionAsync(owner.Id, admin.Id.Value, CancellationToken.None));
            Assert.False(await store.TryLockSessionAsync(owner.Id, expired.Id.Value, CancellationToken.None));
            Assert.False(await store.TryLockSessionAsync(owner.Id, bearer.Id.Value, CancellationToken.None));
            Assert.True(await store.TryLockSessionAsync(owner.Id, ordinary.Id.Value, CancellationToken.None));
            PostgresException conflict = await Assert.ThrowsAsync<PostgresException>(() => database.Database.ExecuteSqlAsync(
                $"""SELECT 1 FROM "UserRefreshTokenSessions" WHERE "Id" = {ordinary.Id.Value} FOR UPDATE NOWAIT"""));
            Assert.Equal(PostgresErrorCodes.LockNotAvailable, conflict.SqlState);
            await transaction.CommitAsync();
        }
        ordinary.Revoke(Now);
        await database.SaveChangesAsync();
        await using IDbContextTransaction next = await context.Database.BeginTransactionAsync();
        Assert.False(await store.TryLockSessionAsync(owner.Id, ordinary.Id.Value, CancellationToken.None));

        UserRefreshTokenSession Session(DateTime expires) => UserRefreshTokenSession.Create(
            RefreshTokenSessionId.New(), owner.Id, "hash", rememberMe: false, "password", ipAddress: null,
            userAgent: null, Now.AddMinutes(-2), expires);
    }

    [RequiresDockerFact]
    public async Task Credentials_AreUniqueOwnerScopedBoundedAndDeletedWithAccount() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("passkey-owner@example.com", "hash");
        var other = User.Create("passkey-other@example.com", "hash");
        database.Users.AddRange(owner, other);
        await database.SaveChangesAsync();
        await using IdentityDbContext context = IdentityContextTestFactory.Create(database.Database.GetConnectionString()!);
        PasskeyStore store = CreateStore(context);
        StoredPasskey first = CreateKey(owner);
        Assert.True(await store.TryAddAsync(first, CancellationToken.None));
        Assert.False(await store.TryAddAsync(CreateKey(other) with { CredentialId = first.CredentialId }, CancellationToken.None));
        Assert.False(await store.TryRemoveAsync(other.Id, first.Id, CancellationToken.None));
        Assert.Empty(await store.ListAsync(other.Id, CancellationToken.None));
        StoredPasskey saved = Assert.Single(await store.ListAsync(owner.Id, CancellationToken.None));
        Assert.Equal(first.PublicKey, saved.PublicKey);
        Assert.Equal(first.Id, saved.Id);
        Assert.Empty(context.ChangeTracker.Entries());

        for (int index = 1; index < 9; index++) {
            Assert.True(await store.TryAddAsync(CreateKey(owner), CancellationToken.None));
        }
        await using IdentityDbContext otherConnection = IdentityContextTestFactory.Create(database.Database.GetConnectionString()!);
        bool[] contenders = await Task.WhenAll(
            store.TryAddAsync(CreateKey(owner), CancellationToken.None),
            CreateStore(otherConnection).TryAddAsync(CreateKey(owner), CancellationToken.None));
        Assert.Single(contenders, succeeded => succeeded);
        Assert.False(await store.TryAddAsync(CreateKey(owner), CancellationToken.None));
        Assert.True(await store.TryRemoveAsync(owner.Id, first.Id, CancellationToken.None));
        Assert.False(await store.TryUpdateUsageAsync(first, 1, Now, CancellationToken.None));
        Assert.True(await store.TryAddAsync(CreateKey(owner), CancellationToken.None));
        database.Users.Remove(owner);
        await database.SaveChangesAsync();
        Assert.Empty(await store.ListAsync(owner.Id, CancellationToken.None));
    }

    [RequiresDockerFact]
    public async Task CredentialUsage_RejectsStaleUpdatesAndHonorsTransactionRollback() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("passkey-counter@example.com", "hash");
        database.Users.Add(owner);
        await database.SaveChangesAsync();
        await using IdentityDbContext context = IdentityContextTestFactory.Create(database.Database.GetConnectionString()!);
        PasskeyStore store = CreateStore(context);
        StoredPasskey key = CreateKey(owner);
        Assert.True(await store.TryAddAsync(key, CancellationToken.None));
        Assert.True(await store.TryUpdateUsageAsync(key, 0, Now.AddMinutes(1), CancellationToken.None));
        Assert.True(await store.TryUpdateUsageAsync(key, 1, Now, CancellationToken.None));
        Assert.False(await store.TryUpdateUsageAsync(key, 2, Now.AddMinutes(2), CancellationToken.None));
        StoredPasskey current = Assert.IsType<StoredPasskey>(await store.GetByCredentialIdAsync(key.CredentialId, CancellationToken.None));
        Assert.Equal(Now.AddMinutes(1), current.LastUsedAtUtc);
        Assert.Equal(1U, current.SignatureCounter);
        Assert.False(await store.TryUpdateUsageAsync(current, 1, Now, CancellationToken.None));
        Assert.False(await store.TryUpdateUsageAsync(current, 0, Now, CancellationToken.None));
        await using (IDbContextTransaction transaction = await context.Database.BeginTransactionAsync()) {
            Assert.True(await store.TryUpdateUsageAsync(current, uint.MaxValue, Now.AddMinutes(5), CancellationToken.None));
            await transaction.RollbackAsync();
        }
        Assert.True(await store.TryUpdateUsageAsync(current, uint.MaxValue, Now.AddMinutes(10), CancellationToken.None));
        Assert.Equal(uint.MaxValue, (await store.GetByCredentialIdAsync(key.CredentialId, CancellationToken.None))?.SignatureCounter);
    }

    [RequiresDockerFact]
    public async Task Challenges_HaveOneConcurrentWinnerAndRejectExpiryBoundary() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        string connectionString = database.Database.GetConnectionString()!;
        await using IdentityDbContext context = IdentityContextTestFactory.Create(connectionString);
        var clock = new FixedClock();
        PasskeyStore store = CreateStore(context, clock);
        var id = Guid.NewGuid();
        DateTime expires = Now.AddMinutes(5);
        await store.CreateChallengeAsync(id, expires, CancellationToken.None);
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        var start = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        Task<bool>[] attempts = [.. Enumerable.Range(0, 4).Select(_ => ConsumeAsync())];
        start.SetResult();
        bool[] outcomes = await Task.WhenAll(attempts).WaitAsync(deadline.Token);
        Assert.Single(outcomes, success => success);
        var expiredId = Guid.NewGuid();
        await store.CreateChallengeAsync(expiredId, expires, CancellationToken.None);
        Assert.False(await store.TryConsumeChallengeAsync(expiredId, expires, CancellationToken.None));
        clock.NowUtc = expires;
        await store.CreateChallengeAsync(Guid.NewGuid(), expires.AddMinutes(5), CancellationToken.None);
        Assert.False(await context.PasskeyChallenges.AsNoTracking().AnyAsync(item => item.Id == expiredId, deadline.Token));

        async Task<bool> ConsumeAsync() {
            await using IdentityDbContext contender = IdentityContextTestFactory.Create(connectionString);
            await start.Task.WaitAsync(deadline.Token);
            return await CreateStore(contender, clock).TryConsumeChallengeAsync(id, Now, deadline.Token);
        }
    }

    private static StoredPasskey CreateKey(User owner) =>
        new(Guid.NewGuid(), owner.Id, Guid.NewGuid().ToString("N"), [1, 2, 3], 0, "Test credential", Now, LastUsedAtUtc: null);

    private static PasskeyStore CreateStore(IdentityDbContext context, TimeProvider? clock = null) =>
        new(context, clock ?? new FixedClock(), static _ => Task.CompletedTask);

    private sealed class FixedClock : TimeProvider {
        public DateTime NowUtc { get; set; } = Now;
        public override DateTimeOffset GetUtcNow() => new(NowUtc);
    }
}
