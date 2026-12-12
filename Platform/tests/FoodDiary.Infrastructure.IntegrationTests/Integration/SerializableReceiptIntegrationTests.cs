using System.Data;
using System.Data.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Persistence.Runtime.Persistence.Shared;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class SerializableReceiptIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task OneConnectionPool_RetriesFromBeforeTheSnapshotAndReleasesTheLockAsync() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var probe = new LockProbe();
        await using FoodDiaryDbContext db = SingleConnectionContext(seed, probe);
        EfAtomicCommandExecutor executor = Executor(db);
        AtomicOperation identity = Operation();
        int attempts = 0;
        var expected = Guid.NewGuid();
        Result<Guid> result = await executor.ExecuteSerializableAsync(identity, _ => {
            attempts++;
            Assert.Equal(IsolationLevel.Serializable, db.Database.CurrentTransaction!.GetDbTransaction().IsolationLevel);
            if (attempts == 1) {
                throw new DbUpdateException("Retry the full write.", new TimeoutException());
            }
            return Task.FromResult(Result.Success(expected));
        });

        Assert.Equal(expected, ResultAssert.Success(result));
        Assert.Equal(2, attempts);
        Assert.Equal(2, probe.SessionLocks);
        Assert.Equal(ConnectionState.Closed, db.Database.GetDbConnection().State);
        Assert.Equal(0, await HeldLocksAsync(db));
        Assert.Single(await db.Set<AtomicCommandReceipt>().AsNoTracking().ToListAsync());
    }

    [RequiresDockerFact]
    public async Task CancellationBeforeHandover_RollsBackAndUnlocksThePooledSessionAsync() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        using var cancellation = new CancellationTokenSource();
        var probe = new LockProbe(cancellation);
        await using FoodDiaryDbContext db = SingleConnectionContext(seed, probe);
        EfAtomicCommandExecutor executor = Executor(db);
        AtomicOperation identity = Operation();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => executor.ExecuteSerializableAsync<Result<Guid>>(
            identity, _ => throw new InvalidOperationException("Handover did not complete."), cancellation.Token));

        Assert.Equal(1, probe.SessionLocks);
        Assert.Null(db.Database.CurrentTransaction);
        Assert.Equal(ConnectionState.Closed, db.Database.GetDbConnection().State);
        Assert.Equal(0, await HeldLocksAsync(db));
        Assert.Empty(await db.Set<AtomicCommandReceipt>().AsNoTracking().ToListAsync(CancellationToken.None));
    }

    [RequiresDockerFact]
    public async Task ConcurrentWaiter_ReadsCommittedReceiptWithoutInvokingItsHandlerAsync() {
        await using FoodDiaryDbContext observer = await databaseFixture.CreateDbContextAsync();
        string connection = observer.Database.GetConnectionString()!;
        await using FoodDiaryDbContext owner = databaseFixture.CreateDbContext(connection);
        await using FoodDiaryDbContext waiter = databaseFixture.CreateDbContext(connection);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        CancellationToken token = timeout.Token;
        await waiter.Database.OpenConnectionAsync(token);
        int waiterPid = ((NpgsqlConnection)waiter.Database.GetDbConnection()).ProcessID;
        AtomicOperation identity = Operation();
        var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var expected = Guid.NewGuid();
        Task<Result<Guid>> first = Executor(owner).ExecuteSerializableAsync(identity, async ct => {
            entered.SetResult();
            await release.Task.WaitAsync(ct);
            return Result.Success(expected);
        }, token);
        await entered.Task.WaitAsync(token);
        Task<Result<Guid>> second = Executor(waiter).ExecuteSerializableAsync<Result<Guid>>(
            identity, _ => throw new InvalidOperationException("The waiter must replay the winner."), token);
        try {
            // Observe actual contention in PostgreSQL before letting the winner commit.
            while (!await observer.Database.SqlQuery<bool>($"""
                       SELECT EXISTS (
                           SELECT 1 FROM pg_locks WHERE pid = {waiterPid} AND locktype = 'advisory' AND NOT granted
                       ) AS "Value"
                       """).SingleAsync(token)) {
                Assert.False(second.IsCompleted, "The retry failed to wait for the owner of the key.");
                await Task.Delay(TimeSpan.FromMilliseconds(25), token);
            }
        } finally {
            release.TrySetResult();
        }
        Result<Guid>[] responses = await Task.WhenAll(first, second);
        Assert.All(responses, response => Assert.Equal(expected, ResultAssert.Success(response)));
        Assert.Single(await observer.Set<AtomicCommandReceipt>().AsNoTracking().ToListAsync(token));
    }

    private static AtomicOperation Operation() =>
        new(Guid.NewGuid(), new string('A', 64), new string('B', 64), TimeSpan.FromDays(1));

    private static FoodDiaryDbContext SingleConnectionContext(FoodDiaryDbContext seed, LockProbe probe) {
        var options = new NpgsqlConnectionStringBuilder(seed.Database.GetConnectionString()) {
            Pooling = true,
            MaxPoolSize = 1,
            Timeout = 5,
            // A pool reset must not hide a leaked advisory lock.
            NoResetOnClose = true,
        };
        return new FoodDiaryDbContext(new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(options.ConnectionString, provider => provider.EnableRetryOnFailure(2, TimeSpan.Zero, errorCodesToAdd: null))
            .AddInterceptors(probe).Options);
    }

    private static EfAtomicCommandExecutor Executor(FoodDiaryDbContext context) {
        var unit = new EfUnitOfWork(context, Substitute.For<IDomainEventPublisher>(), NullLogger<EfUnitOfWork>.Instance);
        return new EfAtomicCommandExecutor(new EfModuleTransactionCoordinator(context, unit), context, TimeProvider.System);
    }

    private static Task<int> HeldLocksAsync(FoodDiaryDbContext db) =>
        db.Database.SqlQueryRaw<int>("""
            SELECT count(*)::int AS "Value" FROM pg_locks WHERE pid = pg_backend_pid() AND locktype = 'advisory'
            """).SingleAsync();

    [ExcludeFromCodeCoverage]
    private sealed class LockProbe(CancellationTokenSource? cancelBeforeTransfer = null) : DbCommandInterceptor {
        public int SessionLocks { get; private set; }

        public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(DbCommand command, CommandEventData eventData,
            InterceptionResult<int> result, CancellationToken cancellationToken = default) {
            if (command.CommandText.Contains("pg_advisory_lock(", StringComparison.Ordinal)) {
                Assert.Null(command.Transaction);
                SessionLocks++;
            }
            if (cancelBeforeTransfer is not null && command.CommandText.Contains("pg_advisory_xact_lock(", StringComparison.Ordinal)) {
                Assert.NotNull(command.Transaction);
                await cancelBeforeTransfer.CancelAsync();
                cancellationToken.ThrowIfCancellationRequested();
            }
            return result;
        }
    }
}
