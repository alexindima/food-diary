using System.Collections.Concurrent;
using System.Globalization;
using System.Net;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Audit.Infrastructure;
using FoodDiary.Email.Infrastructure;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Services;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Notifications.Infrastructure;
using FoodDiary.Modules.Notifications.Infrastructure.Options;
using FoodDiary.Modules.Notifications.Infrastructure.Services;
using FoodDiary.Modules.Notifications.PersistenceModel;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Infrastructure;
using FoodDiary.Outbox.Infrastructure;
using FoodDiary.Persistence.Runtime;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Results;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using WebPush;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedDeliveryContextsIntegrationTests {
    [RequiresDockerTheory]
    [InlineData(true, "renew")]
    [InlineData(true, "remove")]
    [InlineData(true, "unchanged")]
    [InlineData(false, "renew")]
    [InlineData(false, "remove")]
    [InlineData(false, "unchanged")]
    [InlineData(false, "dated")]
    [InlineData(false, "refresh")]
    public async Task WebPushCleanupPreservesFreshSubscriptionsAndDeliveryProgressAsync(bool expired, string change) {
        await using FoodDiaryDbContext observer = await databaseFixture.CreateDbContextAsync();
        await using FoodDiaryDbContext worker = databaseFixture.CreateDbContext(observer.Database.GetConnectionString()!);
        var user = User.Create("delivery-push@example.com", "hash");
        DateTime? expiration = expired ? DateTime.UtcNow.AddDays(-1) : null;
        if (change is "dated") {
            expiration = DateTime.UtcNow.AddDays(1);
        }
        var target = WebPushSubscription.Create(user.Id, "https://example.invalid/target", "key", "auth", expiration);
        var active = WebPushSubscription.Create(user.Id, "https://example.invalid/active", "key", "auth");
        var notification = Notification.Create(user.Id, "test", "{}");
        var message = NotificationWebPushOutboxMessage.Create(notification.Id, DateTime.UtcNow.AddMinutes(-1));
        observer.AddRange(user, target, active, notification, message);
        await observer.SaveChangesAsync();
        observer.ChangeTracker.Clear();

        async Task ChangeDeviceAsync(CancellationToken cancellationToken) {
            if (change is "unchanged" or "dated") {
                return;
            }
            WebPushSubscription current = await observer.Set<WebPushSubscription>().SingleAsync(x => x.Id == target.Id, cancellationToken);
            if (change is "renew") {
                current.Refresh("renewed", "auth", DateTime.UtcNow.AddDays(1));
            } else if (change is "refresh") {
                current.Refresh("key", "auth", expiration);
            } else {
                observer.Remove(current);
            }
            await observer.SaveChangesAsync(cancellationToken);
            observer.ChangeTracker.Clear();
        }

        var client = new WebPushTestClient(target.Endpoint, ChangeDeviceAsync);
        IServiceCollection services = CreateWebPushServices(worker);
        services.AddScoped<IWebPushNotificationSender>(provider => {
            IWebPushSubscriptionReadRepository stored = provider.GetRequiredService<IWebPushSubscriptionReadRepository>();
            IWebPushSubscriptionReadRepository reader = Substitute.For<IWebPushSubscriptionReadRepository>();
            reader.GetByUserAsync(user.Id, Arg.Any<CancellationToken>()).Returns(async call => {
                CancellationToken token = call.Arg<CancellationToken>();
                IReadOnlyList<WebPushSubscription> rows = await stored.GetByUserAsync(user.Id, token);
                if (expired) {
                    // Pause between the stale read and expiry cleanup. Active targets instead change during the HTTP request.
                    await ChangeDeviceAsync(token);
                }
                return rows;
            });
            return CreateWebPushSender(user, reader, provider.GetRequiredService<IWebPushSubscriptionCleanup>(), client);
        });
        await using ServiceProvider provider = services.BuildServiceProvider();
        INotificationWebPushOutboxProcessor processor = provider.GetRequiredService<INotificationWebPushOutboxProcessor>();
        Assert.Equal(1, await processor.ProcessDueAsync(1));
        NotificationWebPushOutboxMessage result = await observer.NotificationWebPushOutbox.AsNoTracking().SingleAsync();
        Assert.NotNull(result.ProcessedOnUtc);
        Assert.Null(result.LockedUntilUtc);
        Assert.Contains(active.Id.Value, result.GetCompletedSubscriptionIds());
        Assert.Equal(0, await processor.ProcessDueAsync(1));
        Assert.Equal(1, client.Delivered);
        Assert.Equal(expired ? 0 : 1, client.Rejected);
        WebPushSubscription? remaining = await observer.Set<WebPushSubscription>().AsNoTracking().SingleOrDefaultAsync(x => x.Id == target.Id);
        if (change is "renew") {
            Assert.NotNull(remaining);
            Assert.Equal("renewed", remaining.P256Dh);
            Assert.True(remaining.ExpirationTimeUtc > DateTime.UtcNow);
        } else if (change is "refresh") {
            Assert.NotNull(remaining);
            Assert.NotNull(remaining.ModifiedOnUtc);
        } else {
            Assert.Null(remaining);
        }
    }

    [RequiresDockerFact]
    public async Task WebPushBacklogAboveLimitResumesFromCommittedReceiptsAsync() {
        await using FoodDiaryDbContext observer = await databaseFixture.CreateDbContextAsync();
        await using FoodDiaryDbContext worker = databaseFixture.CreateDbContext(observer.Database.GetConnectionString()!);
        var user = User.Create("legacy-push@example.com", "hash");
        var notification = Notification.Create(user.Id, "test", "{}");
        var message = NotificationWebPushOutboxMessage.Create(notification.Id, DateTime.UtcNow.AddMinutes(-1));
        observer.AddRange(user, notification, message);
        for (int index = 0; index < 11; index++) {
            observer.Add(WebPushSubscription.Create(user.Id, $"https://example.invalid/{index.ToString(CultureInfo.InvariantCulture)}", "key", "auth"));
        }
        await observer.SaveChangesAsync();
        observer.ChangeTracker.Clear();

        var deliveries = new ConcurrentBag<string>();
        IWebPushClientAdapter client = Substitute.For<IWebPushClientAdapter>();
        client.SendNotificationAsync(Arg.Any<PushSubscription>(), Arg.Any<string>(), Arg.Any<VapidDetails>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                deliveries.Add(call.Arg<PushSubscription>().Endpoint);
                return Task.CompletedTask;
            });
        IServiceCollection services = CreateWebPushServices(worker);
        services.AddScoped<IWebPushNotificationSender>(provider => CreateWebPushSender(user,
            provider.GetRequiredService<IWebPushSubscriptionReadRepository>(), provider.GetRequiredService<IWebPushSubscriptionCleanup>(), client));
        await using ServiceProvider provider = services.BuildServiceProvider();
        INotificationWebPushOutboxProcessor processor = provider.GetRequiredService<INotificationWebPushOutboxProcessor>();
        await processor.ProcessDueAsync(1);
        NotificationWebPushOutboxMessage partial = await observer.NotificationWebPushOutbox.AsNoTracking().SingleAsync();
        Assert.Null(partial.ProcessedOnUtc);
        Assert.Equal(10, partial.GetCompletedSubscriptionIds().Count);
        Assert.Equal(10, deliveries.Count);
        DateTime past = DateTime.UtcNow.AddMinutes(-1);
        await observer.NotificationWebPushOutbox.Where(row => row.Id == message.Id)
            .ExecuteUpdateAsync(update => update.SetProperty(row => row.NextAttemptOnUtc, past));
        Assert.Equal(1, await processor.ProcessDueAsync(1));
        NotificationWebPushOutboxMessage completed = await observer.NotificationWebPushOutbox.AsNoTracking().SingleAsync();
        Assert.NotNull(completed.ProcessedOnUtc);
        Assert.Equal(11, completed.GetCompletedSubscriptionIds().Count);
        Assert.Equal(11, deliveries.Count);
        Assert.Equal(11, deliveries.Distinct(StringComparer.Ordinal).Count());
    }

    private static WebPushNotificationSender CreateWebPushSender(User user, IWebPushSubscriptionReadRepository reader,
        IWebPushSubscriptionCleanup cleanup, IWebPushClientAdapter client) {
        IUserNotificationProfileService profiles = Substitute.For<IUserNotificationProfileService>();
        profiles.GetAsync(user.Id, Arg.Any<CancellationToken>()).Returns(Task.FromResult(Result.Success(
            new UserNotificationProfileModel(user.Id, HasPassword: true, "en", PushNotificationsEnabled: true,
                FastingPushNotificationsEnabled: true, SocialPushNotificationsEnabled: true, 1, 2))));
        var audience = new WebPushDeliveryAudienceService(reader, cleanup, profiles);
        INotificationTextRenderer renderer = Substitute.For<INotificationTextRenderer>();
        renderer.RenderFromPayload(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string?>()).Returns(new NotificationText("Test", "Test"));
        var options = new WebPushOptions { Enabled = true, PublicKey = "test", PrivateKey = "test", Subject = "mailto:tests@example.invalid" };
        return new WebPushNotificationSender(audience, renderer, Options.Create(options), client, TimeProvider.System,
            NullLogger<WebPushNotificationSender>.Instance);
    }

    private static IServiceCollection CreateWebPushServices(FoodDiaryDbContext context) {
        var services = new ServiceCollection();
        services.AddInfrastructure(new ConfigurationBuilder().Build()).AddOutboxProcessing(new ConfigurationBuilder().Build())
            .AddAuditInfrastructure().AddEmailInfrastructure().AddOutboxReplayManagement();
        services.AddUsersPersistence();
        services.AddSingleton(context);
        services.AddSingleton<SharedPersistenceDbContext>(context);
        services.AddSingleton<IDomainEventPublisher, NoEvents>();
        services.AddNotificationsPersistence();
        return services;
    }

    [ExcludeFromCodeCoverage]
    private sealed class WebPushTestClient(string invalidEndpoint, Func<CancellationToken, Task> beforeRejection) : IWebPushClientAdapter {
        public int Delivered { get; private set; }
        public int Rejected { get; private set; }

        public async Task SendNotificationAsync(PushSubscription subscription, string payload, VapidDetails vapidDetails, CancellationToken cancellationToken) {
            if (string.Equals(subscription.Endpoint, invalidEndpoint, StringComparison.Ordinal)) {
                Rejected++;
                await beforeRejection(cancellationToken);
                throw new WebPushException("Gone", subscription, new HttpResponseMessage(HttpStatusCode.Gone));
            }
            Delivered++;
        }
    }
}
