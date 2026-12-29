using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Notifications.Infrastructure.Services;
using FoodDiary.Modules.Notifications.PersistenceModel;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using WebPush;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedDeliveryContextsIntegrationTests {
    [RequiresDockerTheory]
    [InlineData(NotificationTypes.EatingWindowStarted, 19, false, false, 0)]
    [InlineData(NotificationTypes.EatingWindowStarted, 26, false, false, 0)]
    [InlineData(NotificationTypes.FastingWindowStarted, 26, false, false, 0)]
    [InlineData(NotificationTypes.FastingCompleted, 19, false, false, 1)]
    [InlineData(NotificationTypes.FastingCompleted, 19, true, false, 0)]
    [InlineData(NotificationTypes.FastingCompleted, 19, true, true, 1)]
    [InlineData(NotificationTypes.FastingCompleted, 26, false, false, 1)]
    [InlineData(NotificationTypes.FastingCompleted, 43, false, false, 0)]
    public async Task QueuedFastingPush_RechecksOccurrenceBeforeEachDeliveryAsync(
        string type, int elapsedHours, bool stop, bool retryAfterFailure, int expectedAttempts) {
        await using FoodDiaryDbContext owner = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("intermittent-push@example.com", "hash");
        DateTime start = DateTime.UtcNow.AddHours(-elapsedHours);
        var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, start);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, start, 1, 16);
        (string referenceId, int dueHour) = type switch {
            NotificationTypes.EatingWindowStarted => ($"eating-window-started:{occurrence.Id.Value}:1", 16),
            NotificationTypes.FastingWindowStarted => ($"fasting-window-started:{occurrence.Id.Value}:2", 24),
            NotificationTypes.FastingCompleted => ($"fasting-completed:{occurrence.Id.Value}", 16),
            _ => throw new ArgumentOutOfRangeException(nameof(type)),
        };
        var notification = Notification.Create(user.Id, type,
            NotificationPayloads.FastingPhase("Intermittent", "FastingWindow"), referenceId);
        var message = NotificationWebPushOutboxMessage.Create(notification.Id, start.AddHours(dueHour));
        owner.AddRange(user, plan, occurrence, notification, message,
            WebPushSubscription.Create(user.Id, "https://example.invalid/device", PushTestKeys.PublicKey, PushTestKeys.Auth));
        await owner.SaveChangesAsync();

        IWebPushClientAdapter client = Substitute.For<IWebPushClientAdapter>();
        int attempts = 0;
        client.SendNotificationAsync(Arg.Any<PushSubscription>(), Arg.Any<string>(), Arg.Any<VapidDetails>(), Arg.Any<CancellationToken>())
            .Returns(_ => ++attempts == 1 && retryAfterFailure
                ? Task.FromException(new HttpRequestException("Transient failure"))
                : Task.CompletedTask);
        async Task<int> DispatchAsync() {
            await using FoodDiaryDbContext worker = databaseFixture.CreateDbContext(owner.Database.GetConnectionString()!);
            IServiceCollection services = CreateWebPushServices(worker);
            services.AddScoped<IWebPushNotificationSender>(provider => CreateWebPushSender(user,
                provider.GetRequiredService<IWebPushSubscriptionReadRepository>(),
                provider.GetRequiredService<IWebPushSubscriptionCleanup>(), client));
            await using ServiceProvider provider = services.BuildServiceProvider();
            return await provider.GetRequiredService<INotificationWebPushOutboxProcessor>().ProcessDueAsync(1);
        }

        if (retryAfterFailure) {
            Assert.Equal(0, await DispatchAsync());
            Assert.Equal(1, attempts);
            DateTime retry = DateTime.UtcNow.AddMinutes(-1);
            await owner.NotificationWebPushOutbox.Where(row => row.Id == message.Id)
                .ExecuteUpdateAsync(update => update.SetProperty(row => row.NextAttemptOnUtc, retry));
        }
        if (stop) {
            DateTime stopped = DateTime.UtcNow;
            occurrence.Complete(stopped);
            plan.Stop(stopped);
            await owner.SaveChangesAsync();
        }

        Assert.Equal(1, await DispatchAsync());
        NotificationWebPushOutboxMessage completed = await owner.NotificationWebPushOutbox.AsNoTracking().SingleAsync();
        Assert.Multiple(
            () => Assert.NotNull(completed.ProcessedOnUtc),
            () => Assert.Null(completed.DeadLetteredOnUtc),
            () => Assert.Equal(expectedAttempts, attempts),
            () => Assert.Equal(expectedAttempts != 0, completed.LastAttemptOnUtc.HasValue));
        Assert.True(await owner.Notifications.AsNoTracking().AnyAsync(item => item.Id == notification.Id));
    }
}
