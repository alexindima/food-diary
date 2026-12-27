using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Infrastructure.Persistence.Authentication;
using FoodDiary.Modules.Identity.PersistenceModel.Authentication;
using FoodDiary.Modules.Identity.Infrastructure.Persistence;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Caching.Memory;
using System.Security.Cryptography;

namespace FoodDiary.Modules.Identity.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class TelegramOperationStoreIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    private static readonly DateTime Now = new(2026, 9, 12, 12, 0, 0, DateTimeKind.Utc);

    [RequiresDockerFact]
    public async Task ReadyPoll_ThrottlesOnlyEmptyLegacySweepsAcrossScopesAndKeepsReadyWorkFresh() {
        await using IdentityDbContext setup = await IdentityContextTestFactory.CreateAsync(databaseFixture);
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var clock = new Clock();
        var protection = new EphemeralDataProtectionProvider();
        int commands = 0;
        DbContextOptions<IdentityDbContext> options = new DbContextOptionsBuilder<IdentityDbContext>()
            .UseNpgsql(setup.Database.GetConnectionString()!)
            .LogTo(_ => commands++, [RelationalEventId.CommandExecuted]).Options;

        Assert.Empty(await PollAsync(123, 2));
        var writer = new TelegramOperationStore(setup, protection, clock);
        TelegramOperationId? id = await writer.RegisterAsync(123, 1, UserId.New(), 0, "payload", CancellationToken.None);
        Assert.NotNull(id);
        clock.UtcNow = Now.AddSeconds(59);
        Assert.Equal(id.Value, Assert.Single(await PollAsync(123, 1)));
        Assert.Empty(await PollAsync(456, 2));
        clock.UtcNow = Now.AddMinutes(1);
        Assert.Equal(id.Value, Assert.Single(await PollAsync(123, 2)));

        async Task<IReadOnlyList<TelegramOperationId>> PollAsync(long bot, int expectedCommands) {
            commands = 0;
            await using var context = new IdentityDbContext(options);
            var store = new TelegramOperationStore(context, protection, clock, maintenanceCache: cache);
            TelegramReadyOperations page = await store.ListReadyAsync(bot, CancellationToken.None);
            Assert.Equal(page.Ids.Count == 0, page.IsIdle);
            Assert.Equal(expectedCommands, commands);
            return page.Ids;
        }
    }

    [RequiresDockerFact]
    public async Task ReadyPoll_FullLegacySweepKeepsShortPollingUntilBacklogIsErased() {
        await using IdentityDbContext context = await IdentityContextTestFactory.CreateAsync(databaseFixture);
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var store = new TelegramOperationStore(context, new EphemeralDataProtectionProvider(), new Clock(), maintenanceCache: cache);
        context.Set<TelegramOperation>().AddRange(Enumerable.Range(1, 101)
            .Select(index => CreateOperation(index, Now, completed: true)));
        await context.SaveChangesAsync();

        TelegramReadyOperations first = await store.ListReadyAsync(123, CancellationToken.None);
        Assert.Empty(first.Ids);
        Assert.False(first.IsIdle);
        Assert.Equal(1, await context.Set<TelegramOperation>().CountAsync(item =>
            item.ProtectedPayload != string.Empty || item.ProtectedCheckpoint != null));

        TelegramReadyOperations second = await store.ListReadyAsync(123, CancellationToken.None);
        Assert.Empty(second.Ids);
        Assert.True(second.IsIdle);
        Assert.Equal(101, await context.Set<TelegramOperation>().CountAsync(item =>
            item.Completed && item.ProtectedPayload == string.Empty && item.ProtectedCheckpoint == null));
    }

    [RequiresDockerFact]
    public async Task ReadyPoll_LeasedAndDelayedWorkCannotDisplaceReadyRowsOrReorderTies() {
        await using IdentityDbContext context = await IdentityContextTestFactory.CreateAsync(databaseFixture);
        var store = new TelegramOperationStore(context, new EphemeralDataProtectionProvider(), new Clock());
        TelegramOperation[] ready = [.. Enumerable.Range(1, 51)
            .Select(index => CreateOperation(index, Now.AddSeconds(-(index % 2))))];
        context.Set<TelegramOperation>().AddRange(ready);
        context.Set<TelegramOperation>().AddRange(Enumerable.Range(101, 60)
            .Select(index => CreateOperation(index, Now.AddMinutes(-1), leaseUntil: Now.AddMinutes(1))));
        context.Set<TelegramOperation>().AddRange(Enumerable.Range(201, 60)
            .Select(index => CreateOperation(index, Now.AddMinutes(1))));
        await context.SaveChangesAsync();

        TelegramReadyOperations page = await store.ListReadyAsync(123, CancellationToken.None);

        Assert.False(page.IsIdle);
        Assert.Equal(ready.OrderBy(item => item.NextAttemptAtUtc).ThenBy(item => item.Id)
            .Take(50).Select(item => new TelegramOperationId(item.Id)), page.Ids);
    }

    private static TelegramOperation CreateOperation(int index, DateTime due, bool completed = false, DateTime? leaseUntil = null) =>
        new() {
            Id = Guid.NewGuid(),
            BotId = 123,
            UpdateId = index,
            UserId = UserId.New().Value,
            CreatedAtUtc = Now.AddHours(-1),
            NextAttemptAtUtc = due,
            Completed = completed,
            LeaseId = leaseUntil.HasValue ? Guid.NewGuid() : null,
            LeaseExpiresAtUtc = leaseUntil,
            PayloadHash = "hash",
            ProtectedPayload = "legacy-payload",
            ProtectedCheckpoint = "legacy-checkpoint",
        };

    [RequiresDockerFact]
    public async Task InvalidRegistrationOrRetryInput_DoesNotPersistOrLeaseWork() {
        await using IdentityDbContext context = await IdentityContextTestFactory.CreateAsync(databaseFixture);
        var store = new TelegramOperationStore(context, new EphemeralDataProtectionProvider(), new Clock());
        await Assert.ThrowsAsync<ArgumentException>(() => store.RegisterAsync(0, 1, UserId.New(), 1, "payload", CancellationToken.None));
        await Assert.ThrowsAsync<ArgumentException>(() => store.RegisterAsync(123, 1, UserId.New(), 1, new string('я', 16385), CancellationToken.None));
        await Assert.ThrowsAsync<ArgumentException>(() => store.CheckpointAsync(123, TelegramOperationId.New(), TelegramLeaseId.New(), "checkpoint", completed: false, Now.AddDays(2), CancellationToken.None));
        Assert.Null(await store.GetLeaseAsync(123, TelegramOperationId.New(), TelegramLeaseId.New(), CancellationToken.None));
        Assert.Empty(await context.Set<TelegramOperation>().ToArrayAsync());
    }

    [RequiresDockerFact]
    public async Task MissingProtectionKey_PreservesWorkAndAllowsRecoveryAfterKeyRestoration() {
        await using IdentityDbContext context = await IdentityContextTestFactory.CreateAsync(databaseFixture);
        var clock = new Clock();
        var originalProtection = new EphemeralDataProtectionProvider();
        var originalStore = new TelegramOperationStore(context, originalProtection, clock);
        TelegramOperationId? original = await originalStore.RegisterAsync(123, 10, UserId.New(), 1, "original-photo", CancellationToken.None);
        Assert.NotNull(original);
        var replacementStore = new TelegramOperationStore(context, new EphemeralDataProtectionProvider(), clock);
        TelegramOperationId? other = await replacementStore.RegisterAsync(123, 11, UserId.New(), 1, "other-photo", CancellationToken.None);
        Assert.NotNull(other);

        await Assert.ThrowsAsync<CryptographicException>(() => replacementStore.AcquireAsync(123, original.Value, CancellationToken.None));

        TelegramOperation stored = await context.Set<TelegramOperation>().AsNoTracking().SingleAsync(item => item.Id == original.Value.Value);
        Assert.False(stored.Completed);
        Assert.NotEmpty(stored.ProtectedPayload);
        Assert.DoesNotContain(original.Value, (await replacementStore.ListReadyAsync(123, CancellationToken.None)).Ids);
        TelegramOperationLease? otherLease = await replacementStore.AcquireAsync(123, other.Value, CancellationToken.None);
        Assert.NotNull(otherLease);
        Assert.Equal("other-photo", otherLease.Payload);

        clock.UtcNow = stored.LeaseExpiresAtUtc!.Value;
        TelegramOperationLease? restored = await originalStore.AcquireAsync(123, original.Value, CancellationToken.None);
        Assert.NotNull(restored);
        Assert.Equal(original.Value, restored.OperationId);
        Assert.Equal("original-photo", restored.Payload);
    }

    [RequiresDockerFact]
    public async Task Registration_DeduplicatesAndRejectsChangedPayloadOrBinding() {
        await using IdentityDbContext context = await IdentityContextTestFactory.CreateAsync(databaseFixture);
        var store = new TelegramOperationStore(context, new EphemeralDataProtectionProvider(), new Clock());
        var userId = UserId.New();
        TelegramOperationId? operation = await store.RegisterAsync(123, 10, userId, 1, "private-photo-reference", CancellationToken.None);
        Assert.NotNull(operation);
        Assert.Equal(operation, await store.RegisterAsync(123, 10, userId, 1, "private-photo-reference", CancellationToken.None));
        Assert.Null(await store.RegisterAsync(123, 10, userId, 1, "changed", CancellationToken.None));
        Assert.Null(await store.RegisterAsync(123, 10, userId, 2, "private-photo-reference", CancellationToken.None));
        TelegramOperation stored = Assert.Single(await context.Set<TelegramOperation>().AsNoTracking().ToListAsync());
        Assert.DoesNotContain("private-photo-reference", stored.ProtectedPayload, StringComparison.Ordinal);
    }

    [RequiresDockerFact]
    public async Task Lease_RecoveryRejectsStaleWriterAndCompletedOperationCannotRestart() {
        await using IdentityDbContext context = await IdentityContextTestFactory.CreateAsync(databaseFixture);
        var clock = new Clock();
        var store = new TelegramOperationStore(context, new EphemeralDataProtectionProvider(), clock);
        TelegramOperationId? id = await store.RegisterAsync(123, 10, UserId.New(), 1, "payload", CancellationToken.None);
        Assert.NotNull(id);
        TelegramOperationLease? first = await store.AcquireAsync(123, id.Value, CancellationToken.None);
        Assert.NotNull(first);
        Assert.Equal(Now, first.CreatedAtUtc);
        Assert.Null(await store.AcquireAsync(123, id.Value, CancellationToken.None));
        TelegramReadyOperations leased = await store.ListReadyAsync(123, CancellationToken.None);
        Assert.Empty(leased.Ids);
        Assert.False(leased.IsIdle);
        clock.UtcNow = first.LeaseExpiresAtUtc;
        TelegramOperationLease? recovered = await store.AcquireAsync(123, id.Value, CancellationToken.None);
        Assert.NotNull(recovered);
        Assert.Equal(first.CreatedAtUtc, recovered.CreatedAtUtc);
        Assert.False(await store.CheckpointAsync(123, id.Value, first.LeaseId, "stale", completed: false, clock.UtcNow, CancellationToken.None));
        Assert.True(await store.CheckpointAsync(123, id.Value, recovered.LeaseId, "meal-saved", completed: true, clock.UtcNow, CancellationToken.None));
        Assert.Null(await store.AcquireAsync(123, id.Value, CancellationToken.None));
        Assert.True((await store.ListReadyAsync(123, CancellationToken.None)).IsIdle);
        TelegramOperation stored = await context.Set<TelegramOperation>().AsNoTracking().SingleAsync();
        Assert.Empty(stored.ProtectedPayload);
        Assert.Null(stored.ProtectedCheckpoint);
    }

    [RequiresDockerFact]
    public async Task Resume_OnlyCurrentOwnerCanAcceptAndAcceptanceFencesTheSendingLease() {
        await using IdentityDbContext context = await IdentityContextTestFactory.CreateAsync(databaseFixture);
        var clock = new Clock();
        var store = new TelegramOperationStore(context, new EphemeralDataProtectionProvider(), clock);
        var userId = UserId.New();
        TelegramOperationId? id = await store.RegisterAsync(123, 10, userId, 7, "original photo reference", CancellationToken.None);
        Assert.NotNull(id);
        TelegramOperationLease? original = await store.AcquireAsync(123, id.Value, CancellationToken.None);
        Assert.NotNull(original);
        Assert.True(await store.CheckpointAsync(123, id.Value, original.LeaseId, "offered", completed: false, Now, CancellationToken.None));
        TelegramOperationLease? sending = await store.AcquireAsync(123, id.Value, CancellationToken.None);
        Assert.NotNull(sending);

        Assert.False(await store.ResumeAsync(123, id.Value, UserId.New(), 7, "offered", "accepted", CancellationToken.None));
        Assert.False(await store.ResumeAsync(123, id.Value, userId, 8, "offered", "accepted", CancellationToken.None));
        Assert.False(await store.ResumeAsync(124, id.Value, userId, 7, "offered", "accepted", CancellationToken.None));
        Assert.True(await store.ResumeAsync(123, id.Value, userId, 7, "offered", "accepted", CancellationToken.None));
        Assert.False(await store.ResumeAsync(123, id.Value, userId, 7, "offered", "accepted", CancellationToken.None));
        Assert.False(await store.CheckpointAsync(123, id.Value, sending.LeaseId, "offered", completed: false, Now.AddMinutes(15), CancellationToken.None));

        TelegramOperationLease? accepted = await store.AcquireAsync(123, id.Value, CancellationToken.None);
        Assert.NotNull(accepted);
        Assert.Equal("original photo reference", accepted.Payload);
        Assert.Equal("accepted", accepted.Checkpoint);
    }

    [RequiresDockerFact]
    public async Task Resume_RefusesOfferAtExpiryBeforeWorkerClearsThePayload() {
        await using IdentityDbContext context = await IdentityContextTestFactory.CreateAsync(databaseFixture);
        var clock = new Clock();
        var store = new TelegramOperationStore(context, new EphemeralDataProtectionProvider(), clock);
        var userId = UserId.New();
        TelegramOperationId? id = await store.RegisterAsync(123, 10, userId, 1, "photo reference", CancellationToken.None);
        Assert.NotNull(id);
        TelegramOperationLease? lease = await store.AcquireAsync(123, id.Value, CancellationToken.None);
        Assert.NotNull(lease);
        DateTime expiry = Now.AddMinutes(15);
        Assert.True(await store.CheckpointAsync(123, id.Value, lease.LeaseId, "offered", completed: false, expiry, CancellationToken.None));
        TelegramReadyOperations deferred = await store.ListReadyAsync(123, CancellationToken.None);
        Assert.Empty(deferred.Ids);
        Assert.False(deferred.IsIdle);

        clock.UtcNow = expiry;

        Assert.False(await store.ResumeAsync(123, id.Value, userId, 1, "offered", "accepted", CancellationToken.None));
        TelegramOperationLease? expired = await store.AcquireAsync(123, id.Value, CancellationToken.None);
        Assert.NotNull(expired);
        Assert.Equal("offered", expired.Checkpoint);
    }

    [RequiresDockerFact]
    public async Task TerminalCleanup_ErasesOldContentButPreservesDeduplicationAndPendingWork() {
        await using IdentityDbContext context = await IdentityContextTestFactory.CreateAsync(databaseFixture);
        var store = new TelegramOperationStore(context, new EphemeralDataProtectionProvider(), new Clock());
        var userId = UserId.New();
        TelegramOperationId? done = await store.RegisterAsync(123, 10, userId, 1, "original-payload", CancellationToken.None);
        TelegramOperationId? pending = await store.RegisterAsync(123, 11, userId, 1, "pending-payload", CancellationToken.None);
        Assert.NotNull(done);
        Assert.NotNull(pending);
        TelegramOperationLease? lease = await store.AcquireAsync(123, done.Value, CancellationToken.None);
        Assert.NotNull(lease);
        Assert.True(await store.CheckpointAsync(123, done.Value, lease.LeaseId, "private-checkpoint", completed: true, Now, CancellationToken.None));
        await context.Set<TelegramOperation>().Where(item => item.Id == done.Value.Value)
            .ExecuteUpdateAsync(setters => setters.SetProperty(item => item.ProtectedCheckpoint, "legacy-encrypted-content"));

        IReadOnlyList<TelegramOperationId> ready = (await store.ListReadyAsync(123, CancellationToken.None)).Ids;

        Assert.Equal(pending.Value, Assert.Single(ready));
        TelegramOperation record = await context.Set<TelegramOperation>().AsNoTracking().SingleAsync(item => item.Id == done.Value.Value);
        Assert.Empty(record.ProtectedPayload);
        Assert.Null(record.ProtectedCheckpoint);
        Assert.Equal(done, await store.RegisterAsync(123, 10, userId, 1, "original-payload", CancellationToken.None));
        Assert.Null(await store.AcquireAsync(123, done.Value, CancellationToken.None));
        TelegramOperationLease? pendingLease = await store.AcquireAsync(123, pending.Value, CancellationToken.None);
        Assert.NotNull(pendingLease);
        Assert.Equal("pending-payload", pendingLease.Payload);
    }

    [RequiresDockerFact]
    public async Task ConcurrentWorkers_OnlyOneAcquiresAndCancellationFencesItsWrites() {
        await using IdentityDbContext setup = await IdentityContextTestFactory.CreateAsync(databaseFixture);
        string connection = setup.Database.GetConnectionString()!;
        var protection = new EphemeralDataProtectionProvider();
        var userId = UserId.New();
        var store = new TelegramOperationStore(setup, protection, new Clock());
        TelegramOperationId? id = await store.RegisterAsync(123, 10, userId, 1, "payload", CancellationToken.None);
        Assert.NotNull(id);
        var start = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        Task<TelegramOperationLease?>[] attempts = [.. Enumerable.Range(0, 4).Select(_ => AcquireAsync())];
        start.SetResult();
        TelegramOperationLease?[] results = await Task.WhenAll(attempts);
        TelegramOperationLease lease = Assert.Single(results.OfType<TelegramOperationLease>());
        await store.CancelUserAsync(userId, CancellationToken.None);
        Assert.False(await store.CheckpointAsync(123, id.Value, lease.LeaseId, "after-disconnect", completed: false, Now, CancellationToken.None));

        async Task<TelegramOperationLease?> AcquireAsync() {
            await using IdentityDbContext context = IdentityContextTestFactory.Create(connection);
            await start.Task;
            return await new TelegramOperationStore(context, protection, new Clock()).AcquireAsync(123, id.Value, CancellationToken.None);
        }
    }

    private sealed class Clock : TimeProvider {
        public DateTime UtcNow { get; set; } = Now;
        public override DateTimeOffset GetUtcNow() => new(UtcNow);
    }
}
