using System.Data.Common;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Notifications.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Notifications.PersistenceModel;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedDeliveryContextsIntegrationTests {
    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task WebPushHistoryIsReadOncePerBatchAndLostClaimsDoNotBlockPeersAsync(bool competingClaim) {
        await using FoodDiaryDbContext observer = await databaseFixture.CreateDbContextAsync();
        var noisy = User.Create($"noisy-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"other-{Guid.NewGuid():N}@example.com", "hash");
        observer.Users.AddRange(noisy, other);
        var first = Notification.Create(noisy.Id, "test", "{}");
        var second = Notification.Create(noisy.Id, "test", "{}");
        var peer = Notification.Create(other.Id, "test", "{}");
        observer.Notifications.AddRange(first, second, peer);
        DateTime now = DateTime.UtcNow;
        var oldest = NotificationWebPushOutboxMessage.Create(first.Id, now.AddMinutes(-3));
        observer.NotificationWebPushOutbox.AddRange(oldest,
            NotificationWebPushOutboxMessage.Create(second.Id, now.AddMinutes(-2)),
            NotificationWebPushOutboxMessage.Create(peer.Id, now.AddMinutes(-1)));
        await observer.SaveChangesAsync();
        var probe = new WebPushHistoryProbe(async token => {
            if (competingClaim) {
                await observer.NotificationWebPushOutbox.Where(message => message.Id == oldest.Id)
                    .ExecuteUpdateAsync(setters => setters.SetProperty(message => message.LockedBy, "peer")
                        .SetProperty(message => message.LockedUntilUtc, now.AddHours(1)), token);
            }
        });
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(observer.Database.GetConnectionString()).AddInterceptors(probe).Options;
        await using var worker = new FoodDiaryDbContext(options);
        await using ServiceProvider provider = CreateProvider(worker);
        var delivered = new List<NotificationId>();
        provider.GetRequiredService<IWebPushNotificationSender>()
            .SendBatchAsync(Arg.Any<Notification>(), Arg.Any<IReadOnlySet<Guid>>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                delivered.Add(call.Arg<Notification>().Id);
                return WebPushDeliveryOutcome.Skipped;
            });

        int processed = await provider.GetRequiredService<INotificationWebPushOutboxProcessor>().ProcessDueAsync(3);

        Assert.Equal(1, probe.HistoryReads);
        Assert.Equal(1, probe.MessageLookups); // Only the second turn for the user with two messages.
        Assert.Equal(competingClaim ? 2 : 3, processed);
        NotificationId[] expected = competingClaim ? [peer.Id, second.Id] : [first.Id, peer.Id, second.Id];
        Assert.Equal(expected, delivered);
        if (competingClaim) {
            NotificationWebPushOutboxMessage untouched = await observer.NotificationWebPushOutbox.AsNoTracking()
                .SingleAsync(message => message.Id == oldest.Id);
            Assert.Null(untouched.ProcessedOnUtc);
            Assert.Equal("peer", untouched.LockedBy);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class WebPushHistoryProbe(Func<CancellationToken, Task> beforeFirstClaim) : DbCommandInterceptor {
        private bool _claimed;
        public int HistoryReads { get; private set; }
        public int MessageLookups { get; private set; }

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default) {
            if (command.CommandText.Contains("MAX(", StringComparison.OrdinalIgnoreCase) &&
                command.CommandText.Contains("LastAttemptOnUtc", StringComparison.Ordinal)) {
                HistoryReads++;
            } else if (command.CommandText.Contains("NotificationWebPushOutbox", StringComparison.Ordinal) &&
                command.CommandText.Contains("NextAttemptOnUtc", StringComparison.Ordinal) &&
                command.CommandText.Contains("LIMIT 1", StringComparison.OrdinalIgnoreCase) &&
                command.CommandText.Contains("ORDER BY", StringComparison.OrdinalIgnoreCase)) {
                MessageLookups++;
            }
            if (!_claimed && command.CommandText.Contains("FOR UPDATE SKIP LOCKED", StringComparison.Ordinal)) {
                _claimed = true;
                await beforeFirstClaim(cancellationToken);
            }
            return result;
        }
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task WebPushFairnessSurvivesScopesAndFailedDeliveryAsync(bool failFirst) {
        await using FoodDiaryDbContext central = await databaseFixture.CreateDbContextAsync();
        var noisy = User.Create($"noisy-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"other-{Guid.NewGuid():N}@example.com", "hash");
        central.Users.AddRange(noisy, other);
        var first = Notification.Create(noisy.Id, "test", "{}");
        var second = Notification.Create(noisy.Id, "test", "{}");
        var victim = Notification.Create(other.Id, "test", "{}");
        central.Notifications.AddRange(first, second, victim);
        DateTime now = DateTime.UtcNow;
        // Retained legacy history has no LastAttemptOnUtc. Exercise the aggregate
        // over a substantial history, not just the three pending rows.
        for (int index = 0; index < 1000; index++) {
            var historical = Notification.Create(index % 2 == 0 ? noisy.Id : other.Id, "test", "{}");
            central.Notifications.Add(historical);
            var deliveredMessage = NotificationWebPushOutboxMessage.Create(historical.Id, now.AddDays(-5));
            deliveredMessage.MarkProcessed(now.AddDays(-4));
            central.NotificationWebPushOutbox.Add(deliveredMessage);
        }
        central.NotificationWebPushOutbox.AddRange(
            NotificationWebPushOutboxMessage.Create(first.Id, now.AddMinutes(-3)),
            NotificationWebPushOutboxMessage.Create(second.Id, now.AddMinutes(-2)),
            NotificationWebPushOutboxMessage.Create(victim.Id, now.AddMinutes(-1)));
        await central.SaveChangesAsync();
        var delivered = new List<NotificationId>();
        for (int attempt = 0; attempt < 2; attempt++) {
            DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
                .UseNpgsql(central.Database.GetConnectionString()).Options;
            await using var scopeCentral = new FoodDiaryDbContext(options);
            await using ServiceProvider provider = CreateProvider(scopeCentral);
            IWebPushNotificationSender sender = provider.GetRequiredService<IWebPushNotificationSender>();
            sender.SendBatchAsync(Arg.Any<Notification>(), Arg.Any<IReadOnlySet<Guid>>(), Arg.Any<CancellationToken>())
                .Returns(call => {
                    Notification notification = call.Arg<Notification>();
                    delivered.Add(notification.Id);
                    return failFirst && notification.Id == first.Id
                        ? Task.FromException<WebPushDeliveryOutcome>(new HttpRequestException("Slow endpoint"))
                        : Task.FromResult(WebPushDeliveryOutcome.Skipped);
                });
            await provider.GetRequiredService<INotificationWebPushOutboxProcessor>().ProcessDueAsync(1);
        }

        Assert.Equal(new[] { first.Id, victim.Id }, delivered);
        Assert.NotNull((await central.NotificationWebPushOutbox.AsNoTracking()
            .SingleAsync(message => message.NotificationId == first.Id)).LastAttemptOnUtc);
        Assert.NotNull((await central.NotificationWebPushOutbox.AsNoTracking()
            .SingleAsync(message => message.NotificationId == victim.Id)).ProcessedOnUtc);
    }
}
