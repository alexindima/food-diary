using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using System.Data;
using FoodDiary.Modules.Wearables.Infrastructure.Persistence;
using FoodDiary.Modules.Wearables.Application.Abstractions.Common;
using Microsoft.Extensions.DependencyInjection;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Wearables.Domain.Entities;
using FoodDiary.Modules.Wearables.Domain.Enums;
using FoodDiary.Modules.Wearables.Domain.ValueObjects;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace FoodDiary.Modules.Wearables.Infrastructure.IntegrationTests;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class WearableTransactionRunnerIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task ExecuteSerializedAsync_DoesNotHoldTransactionWhileOperationRuns() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        await using ServiceProvider provider = WearableTestComposition.CreateProvider(context);
        IWearableTransactionRunner runner = provider.GetRequiredService<IWearableTransactionRunner>();

        bool result = await runner.ExecuteSerializedAsync(
            $"wearable-transaction-scope:{Guid.NewGuid():N}",
            _ => {
                Assert.Null(context.Database.CurrentTransaction);
                Assert.Equal(ConnectionState.Closed, context.Database.GetDbConnection().State);
                return Task.FromResult(true);
            },
            CancellationToken.None);

        Assert.True(result);
        Assert.Null(context.Database.CurrentTransaction);
    }

    [RequiresDockerFact]
    public async Task ExecuteSerializedAsync_WhenCallerCancelsAfterExchange_CommitsConnectionAndReplayIdentity() {
        var user = User.Create($"wearable-commit-{Guid.NewGuid():N}@example.com", "hash");
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        context.Users.Add(user);
        await context.SaveChangesAsync();
        await using ServiceProvider provider = WearableTestComposition.CreateProvider(context);
        IWearableTransactionRunner runner = provider.GetRequiredService<IWearableTransactionRunner>();
        using var caller = new CancellationTokenSource();
        string requestId = Guid.NewGuid().ToString("N");

        await runner.ExecuteSerializedAsync($"wearable-connect:{user.Id.Value:N}:{WearableProvider.Fitbit}", async token => {
            token.ThrowIfCancellationRequested();
            var connection = WearableConnection.Create(user.Id, WearableProvider.Fitbit, "external",
                ProtectedWearableToken.FromProtectedValue("fdp1:access-token"),
                ProtectedWearableToken.FromProtectedValue("fdp1:refresh-token"), tokenExpiresAtUtc: null);
            connection.RecordConnectRequest(requestId, new string('A', 64));
            provider.GetRequiredService<WearablesDbContext>().WearableConnections.Add(connection);
            await caller.CancelAsync();
            return true;
        }, caller.Token);

        await using FoodDiaryDbContext verify = CreateContext(context);
        WearableConnection saved = await verify.WearableConnections.SingleAsync(row => row.UserId == user.Id, CancellationToken.None);
        Assert.Equal(requestId, saved.LastConnectRequestId);
        Assert.True(saved.RefreshToken?.IsProtected);
    }

    [RequiresDockerFact]
    public async Task ExecuteSerializedAsync_WhenConnectionCreationRaces_CreatesSingleConnection() {
        var user = User.Create("wearable-race@example.com", "hash");
        await using FoodDiaryDbContext seedContext = await databaseFixture.CreateDbContextAsync();
        seedContext.Users.Add(user);
        await seedContext.SaveChangesAsync();

        await using FoodDiaryDbContext firstContext = CreateContext(seedContext);
        await using FoodDiaryDbContext secondContext = CreateContext(seedContext);
        await using ServiceProvider firstProvider = WearableTestComposition.CreateProvider(firstContext);
        IWearableTransactionRunner firstRunner = firstProvider.GetRequiredService<IWearableTransactionRunner>();
        await using ServiceProvider secondProvider = WearableTestComposition.CreateProvider(secondContext);
        IWearableTransactionRunner secondRunner = secondProvider.GetRequiredService<IWearableTransactionRunner>();
        string serializationKey = $"wearable-connect:{user.Id.Value:N}:{WearableProvider.Fitbit}";

        await Task.WhenAll(
            CreateConnectionIfMissingAsync(firstRunner, firstProvider.GetRequiredService<WearablesDbContext>(), serializationKey, user.Id, "first"),
            CreateConnectionIfMissingAsync(secondRunner, secondProvider.GetRequiredService<WearablesDbContext>(), serializationKey, user.Id, "second"));

        await using FoodDiaryDbContext verificationContext = CreateContext(seedContext);
        int connectionCount = await verificationContext.WearableConnections
            .CountAsync(connection => connection.UserId == user.Id && connection.Provider == WearableProvider.Fitbit);

        Assert.Equal(1, connectionCount);
    }

    [RequiresDockerFact]
    public async Task ExecuteSerializedAsync_WhenDailySyncCreationRaces_CreatesSingleEntry() {
        var user = User.Create("wearable-sync-race@example.com", "hash");
        var date = new DateTime(2026, 8, 28, 0, 0, 0, DateTimeKind.Utc);
        await using FoodDiaryDbContext seedContext = await databaseFixture.CreateDbContextAsync();
        seedContext.Users.Add(user);
        await seedContext.SaveChangesAsync();

        await using FoodDiaryDbContext firstContext = CreateContext(seedContext);
        await using FoodDiaryDbContext secondContext = CreateContext(seedContext);
        await using ServiceProvider firstProvider = WearableTestComposition.CreateProvider(firstContext);
        IWearableTransactionRunner firstRunner = firstProvider.GetRequiredService<IWearableTransactionRunner>();
        await using ServiceProvider secondProvider = WearableTestComposition.CreateProvider(secondContext);
        IWearableTransactionRunner secondRunner = secondProvider.GetRequiredService<IWearableTransactionRunner>();
        string serializationKey = FormattableString.Invariant(
            $"wearable-sync:{user.Id.Value:N}:{WearableProvider.Fitbit}:{date:yyyy-MM-dd}");

        await Task.WhenAll(
            CreateSyncEntryIfMissingAsync(firstRunner, firstProvider.GetRequiredService<WearablesDbContext>(), serializationKey, user.Id, date, 1000),
            CreateSyncEntryIfMissingAsync(secondRunner, secondProvider.GetRequiredService<WearablesDbContext>(), serializationKey, user.Id, date, 2000));

        await using FoodDiaryDbContext verificationContext = CreateContext(seedContext);
        List<WearableSyncEntry> entries = await verificationContext.WearableSyncEntries
            .Where(entry =>
                entry.UserId == user.Id &&
                entry.Provider == WearableProvider.Fitbit &&
                entry.DataType == WearableDataType.Steps &&
                entry.Date == date)
            .ToListAsync();

        Assert.Single(entries);
    }

    private static Task<bool> CreateConnectionIfMissingAsync(
        IWearableTransactionRunner runner,
        WearablesDbContext context,
        string serializationKey,
        UserId userId,
        string externalUserId) =>
        runner.ExecuteSerializedAsync(
            serializationKey,
            async cancellationToken => {
                bool exists = await context.WearableConnections.AnyAsync(
                    connection => connection.UserId == userId && connection.Provider == WearableProvider.Fitbit,
                    cancellationToken);
                if (exists) {
                    return false;
                }

                await Task.Delay(TimeSpan.FromMilliseconds(25), cancellationToken);
                context.WearableConnections.Add(WearableConnection.Create(
                    userId,
                    WearableProvider.Fitbit,
                    externalUserId,
                    ProtectedWearableToken.FromProtectedValue("fdp1:access-token"),
                    refreshToken: null,
                    tokenExpiresAtUtc: null));
                return true;
            },
            CancellationToken.None);

    private static Task<bool> CreateSyncEntryIfMissingAsync(
        IWearableTransactionRunner runner,
        WearablesDbContext context,
        string serializationKey,
        UserId userId,
        DateTime date,
        double value) =>
        runner.ExecuteSerializedAsync(
            serializationKey,
            async cancellationToken => {
                WearableSyncEntry? existing = await context.WearableSyncEntries.SingleOrDefaultAsync(
                    entry =>
                        entry.UserId == userId &&
                        entry.Provider == WearableProvider.Fitbit &&
                        entry.DataType == WearableDataType.Steps &&
                        entry.Date == date,
                    cancellationToken);
                if (existing is not null) {
                    existing.UpdateValue(value);
                    return false;
                }

                await Task.Delay(TimeSpan.FromMilliseconds(25), cancellationToken);
                context.WearableSyncEntries.Add(WearableSyncEntry.Create(
                    userId,
                    WearableProvider.Fitbit,
                    WearableDataType.Steps,
                    date,
                    value));
                return true;
            },
            CancellationToken.None);

    private static FoodDiaryDbContext CreateContext(FoodDiaryDbContext sourceContext) {
        string connectionString = sourceContext.Database.GetConnectionString()
            ?? throw new InvalidOperationException("Source context does not have a connection string.");
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(new NpgsqlConnectionStringBuilder(connectionString).ConnectionString, options => options.EnableRetryOnFailure())
            .Options;
        return new FoodDiaryDbContext(options);
    }
}
