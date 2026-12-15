using System.Data.Common;
using System.Globalization;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Notifications.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class NotificationRepositoryIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerTheory]
    [InlineData(0, 0)]
    [InlineData(1, 1)]
    [InlineData(3, 2)]
    public async Task DeleteExpiredBatchAsync_ReadAfterSelection_RetainsBothKindsAndRefillsTheBatch(int backlog, int expectedDeleted) {
        await using FoodDiaryDbContext writer = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("read-while-cleaning@example.com", "hash");
        var other = User.Create("still-expired@example.com", "hash");
        writer.Users.AddRange(owner, other);
        writer.Notifications.AddRange(Notification.Create(owner.Id, "standard", "{}"),
            Notification.Create(owner.Id, "transient", "{}"));
        for (int i = 0; i < backlog; i++) {
            writer.Notifications.Add(Notification.Create(other.Id, "standard", "{}", i.ToString(CultureInfo.InvariantCulture)));
        }
        await writer.SaveChangesAsync();
        DateTime now = FixedTime.GetUtcNow().UtcDateTime;
        await writer.Notifications.Where(n => n.UserId == owner.Id)
            .ExecuteUpdateAsync(set => set.SetProperty(n => n.CreatedOnUtc, now.AddDays(-92)));
        await writer.Notifications.Where(n => n.UserId == other.Id)
            .ExecuteUpdateAsync(set => set.SetProperty(n => n.CreatedOnUtc, now.AddDays(-91)));
        writer.ChangeTracker.Clear();

        var reader = new NotificationRepository(writer.Notifications, FixedTime);
        var race = new BeforeFirstDelete(token => reader.MarkAllReadAsync(owner.Id, token));
        await using FoodDiaryDbContext cleanup = CreateVerificationContext(writer, race);
        var repository = new NotificationRepository(cleanup.Notifications, FixedTime);
        int deleted = await repository.DeleteExpiredBatchAsync(
            ["transient"], now.AddDays(-3), now.AddDays(-7), now.AddDays(-60), now.AddDays(-90), batchSize: 2);

        Assert.True(race.MarkedRead);
        Assert.Equal(expectedDeleted, deleted);
        Assert.Empty(cleanup.ChangeTracker.Entries());
        Assert.Equal(2, await writer.Notifications.CountAsync(n => n.UserId == owner.Id && n.IsRead && n.ReadAtUtc == now));
        Assert.Equal(backlog - expectedDeleted, await writer.Notifications.CountAsync(n => n.UserId == other.Id));

        // The opposite order is also safe. Reading after a committed deletion cannot resurrect it.
        await reader.MarkAllReadAsync(other.Id);
        Assert.Equal(backlog - expectedDeleted, await writer.Notifications.CountAsync(n => n.UserId == other.Id && n.IsRead));
    }

    [ExcludeFromCodeCoverage]
    private sealed class BeforeFirstDelete(Func<CancellationToken, Task> markRead) : DbCommandInterceptor {
        public bool MarkedRead { get; private set; }

        public override async ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default) {
            if (!MarkedRead && command.CommandText.Contains("DELETE FROM", StringComparison.Ordinal)) {
                await markRead(cancellationToken);
                MarkedRead = true;
            }
            return result;
        }
    }

    [RequiresDockerFact]
    public async Task DeleteExpiredBatchAsync_WhenReadRecently_KeepsOldCreatedNotification() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("recent-read-notification@example.com", "hash");
        var notification = Notification.Create(user.Id, NotificationTypes.FastingCompleted, NotificationPayloads.Empty());

        context.Users.Add(user);
        context.Notifications.Add(notification);
        await context.SaveChangesAsync();

        var createdBeforeRetentionCutoff = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var readAfterRetentionCutoff = new DateTime(2026, 5, 20, 0, 0, 0, DateTimeKind.Utc);

        await context.Notifications
            .Where(n => n.Id == notification.Id)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(n => n.CreatedOnUtc, createdBeforeRetentionCutoff)
                .SetProperty(n => n.IsRead, valueExpression: true)
                .SetProperty(n => n.ReadAtUtc, readAfterRetentionCutoff));

        var repository = new NotificationRepository(context.Notifications, FixedTime);
        int deleted = await repository.DeleteExpiredBatchAsync(
            [],
            transientReadOlderThanUtc: new DateTime(2026, 5, 1, 0, 0, 0, DateTimeKind.Utc),
            transientUnreadOlderThanUtc: new DateTime(2026, 5, 1, 0, 0, 0, DateTimeKind.Utc),
            standardReadOlderThanUtc: new DateTime(2026, 5, 1, 0, 0, 0, DateTimeKind.Utc),
            standardUnreadOlderThanUtc: new DateTime(2026, 5, 1, 0, 0, 0, DateTimeKind.Utc),
            batchSize: 10);
        await context.SaveChangesAsync();

        await using FoodDiaryDbContext verificationContext = CreateVerificationContext(context);

        Assert.Equal(0, deleted);
        Assert.True(await verificationContext.Notifications.AnyAsync(n => n.Id == notification.Id));
    }

    [RequiresDockerFact]
    public async Task DeleteExpiredBatchAsync_WhenReadBeforeRetentionCutoff_DeletesByReadTimestamp() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("expired-read-notification@example.com", "hash");
        var notification = Notification.Create(user.Id, NotificationTypes.FastingCompleted, NotificationPayloads.Empty());

        context.Users.Add(user);
        context.Notifications.Add(notification);
        await context.SaveChangesAsync();

        await context.Notifications
            .Where(n => n.Id == notification.Id)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(n => n.CreatedOnUtc, new DateTime(2026, 5, 20, 0, 0, 0, DateTimeKind.Utc))
                .SetProperty(n => n.IsRead, valueExpression: true)
                .SetProperty(n => n.ReadAtUtc, new DateTime(2026, 4, 1, 0, 0, 0, DateTimeKind.Utc)));

        var repository = new NotificationRepository(context.Notifications, FixedTime);
        int deleted = await repository.DeleteExpiredBatchAsync(
            [],
            transientReadOlderThanUtc: new DateTime(2026, 5, 1, 0, 0, 0, DateTimeKind.Utc),
            transientUnreadOlderThanUtc: new DateTime(2026, 5, 1, 0, 0, 0, DateTimeKind.Utc),
            standardReadOlderThanUtc: new DateTime(2026, 5, 1, 0, 0, 0, DateTimeKind.Utc),
            standardUnreadOlderThanUtc: new DateTime(2026, 5, 1, 0, 0, 0, DateTimeKind.Utc),
            batchSize: 10);
        await context.SaveChangesAsync();

        await using FoodDiaryDbContext verificationContext = CreateVerificationContext(context);

        Assert.Equal(1, deleted);
        Assert.False(await verificationContext.Notifications.AnyAsync(n => n.Id == notification.Id));
    }

    private static FoodDiaryDbContext CreateVerificationContext(FoodDiaryDbContext sourceContext, params IInterceptor[] interceptors) {
        string connectionString = sourceContext.Database.GetConnectionString()
            ?? throw new InvalidOperationException("Source context does not have a connection string.");

        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(new NpgsqlConnectionStringBuilder(connectionString).ConnectionString)
            .AddInterceptors(interceptors)
            .Options;

        return new FoodDiaryDbContext(options);
    }

    private static readonly TimeProvider FixedTime = new FixedTimeProvider();

    [ExcludeFromCodeCoverage]
    private sealed class FixedTimeProvider : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(2026, 5, 21, 0, 0, 0, TimeSpan.Zero);
    }
}
