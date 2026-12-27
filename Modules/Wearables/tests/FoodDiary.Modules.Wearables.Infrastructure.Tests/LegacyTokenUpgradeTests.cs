using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Wearables.Application.Abstractions.Common;
using FoodDiary.Modules.Wearables.Application.Abstractions.Models;
using FoodDiary.Modules.Wearables.Application.Commands.SyncWearableData;
using FoodDiary.Modules.Wearables.Domain.Entities;
using FoodDiary.Modules.Wearables.Domain.Enums;
using FoodDiary.Modules.Wearables.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Wearables.Infrastructure.Persistence;
using FoodDiary.Results;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Wearables.Infrastructure.Tests;

[ExcludeFromCodeCoverage]
public sealed class LegacyTokenUpgradeTests {
    [Fact]
    public async Task SyncWearableData_WithLegacyAccessAndNoRefreshToken_UpgradesAccessToken() {
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N"))
            .Options;
        await using var context = new FoodDiaryDbContext(options);
        var userId = UserId.New();
        var connection = WearableConnection.Create(
            userId,
            WearableProvider.Fitbit,
            "external-user",
            ProtectedWearableToken.FromProtectedValue("fdp1:initial"),
            refreshToken: null,
            tokenExpiresAtUtc: null);
        context.WearableConnections.Add(connection);
        await context.SaveChangesAsync();
        context.Entry(connection).Property(nameof(WearableConnection.AccessToken)).CurrentValue =
            ProtectedWearableToken.FromStoredValue("legacy-access-token");
        var connectionRepository = new WearableConnectionRepository(context.WearableConnections);
        var syncRepository = new WearableSyncRepository(context.WearableSyncEntries, context.WearableConnections);
        var protector = new TestTokenProtector();
        var handler = new SyncWearableDataCommandHandler(
            [new TestWearableClient()],
            connectionRepository,
            syncRepository,
            new InlineTransactionRunner(context),
            new AllowCurrentUserAccessService(),
            protector,
            new TestUnitOfWork(context), privacy: PrivacyTestReader.Accepted());

        Result<WearableDailySummaryModel> result = await handler.Handle(
            new SyncWearableDataCommand(userId.Value, "Fitbit", new DateTime(2026, 8, 15, 0, 0, 0, DateTimeKind.Utc)),
            CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal("fdp1:legacy-access-token", connection.AccessToken.Value);
        Assert.Null(connection.RefreshToken);
    }

    [Fact]
    public async Task SyncWearableData_AfterAccountSwitch_ExcludesMissingMetricsAndKeepsHistory() {
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N"))
            .Options;
        await using var context = new FoodDiaryDbContext(options);
        var userId = UserId.New();
        var protector = new TestTokenProtector();
        var connection = WearableConnection.Create(userId, WearableProvider.Fitbit, "first",
            protector.Protect("first"), refreshToken: null, tokenExpiresAtUtc: null);
        context.WearableConnections.Add(connection);
        await context.SaveChangesAsync();

        var sync = new WearableSyncRepository(context.WearableSyncEntries, context.WearableConnections);
        var command = new SyncWearableDataCommand(userId.Value, "Fitbit", new DateTime(2026, 8, 15, 0, 0, 0, DateTimeKind.Utc));
        Task<Result<WearableDailySummaryModel>> ImportAsync(params WearableDataPoint[] readings) =>
            new SyncWearableDataCommandHandler(
                [new TestWearableClient(readings)], new WearableConnectionRepository(context.WearableConnections),
                sync, new InlineTransactionRunner(context), new AllowCurrentUserAccessService(), protector,
                new TestUnitOfWork(context), privacy: PrivacyTestReader.Accepted()).Handle(command, CancellationToken.None);

        Result<WearableDailySummaryModel> original = await ImportAsync(
            new WearableDataPoint(WearableDataType.Steps, 1000), new WearableDataPoint(WearableDataType.HeartRate, 65));
        Assert.True(original.IsSuccess);
        Assert.Equal(65, original.Value.HeartRate);
        connection.Deactivate();
        connection.Reconnect("second", protector.Protect("second"), refreshToken: null, tokenExpiresAtUtc: null);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        Result<WearableDailySummaryModel> current = await ImportAsync(new WearableDataPoint(WearableDataType.Steps, 2000));
        Assert.True(current.IsSuccess);
        Assert.Equal(2000, current.Value.Steps);
        Assert.Null(current.Value.HeartRate);
        Assert.Equal(3, await context.WearableSyncEntries.CountAsync());
        Assert.Equal(1, Assert.Single(await sync.GetDailySummaryAsync(userId, command.Date)).SourceRevision);
    }

    [ExcludeFromCodeCoverage]
    private sealed class InlineTransactionRunner(FoodDiaryDbContext context) : IWearableTransactionRunner {
        public async Task<TResult> ExecuteSerializedAsync<TResult>(
            string serializationKey,
            Func<CancellationToken, Task<TResult>> operation,
            CancellationToken cancellationToken = default) {
            TResult result = await operation(cancellationToken);
            // The real session coordinator commits pending writes before the handler reads the summary.
            if (result is Result<bool> { IsSuccess: true }) {
                await context.SaveChangesAsync(cancellationToken);
            }
            return result;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class TestUnitOfWork(FoodDiaryDbContext context) : IUnitOfWork {
        public void DiscardChanges() => context.ChangeTracker.Clear();

        public bool HasPendingChanges => context.ChangeTracker.HasChanges();

        public async Task SaveChangesAsync(CancellationToken cancellationToken = default) =>
            await context.SaveChangesAsync(cancellationToken);
    }

    [ExcludeFromCodeCoverage]
    private sealed class AllowCurrentUserAccessService : ICurrentUserAccessService {
        public Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<Error?>(null);
    }

    [ExcludeFromCodeCoverage]
    private sealed class TestTokenProtector : IWearableTokenProtector {
        public ProtectedWearableToken Protect(string token) => ProtectedWearableToken.FromProtectedValue($"fdp1:{token}");
        public string Unprotect(ProtectedWearableToken protectedToken) => protectedToken.IsProtected
            ? protectedToken.Value[5..]
            : protectedToken.Value;
    }

    [ExcludeFromCodeCoverage]
    private sealed class TestWearableClient(params WearableDataPoint[] readings) : IWearableClient {
        public WearableProvider Provider => WearableProvider.Fitbit;
        public string GetAuthorizationUrl(string state) => throw new NotSupportedException();
        public Task<WearableTokenResult?> ExchangeCodeAsync(string code, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<Result<WearableTokenResult>> RefreshTokenAsync(string refreshToken, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<Result<IReadOnlyList<WearableDataPoint>>> FetchDailyDataAsync(string accessToken, DateTime date, CancellationToken cancellationToken = default) =>
            Task.FromResult(Result.Success<IReadOnlyList<WearableDataPoint>>(readings));
    }
}
