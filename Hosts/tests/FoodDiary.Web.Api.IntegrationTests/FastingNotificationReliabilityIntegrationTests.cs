using System.Data.Common;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Fasting.Contracts.Commands.SendFastingNotifications;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Notifications.Contracts.Commands.CleanupExpiredNotifications;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class FastingNotificationReliabilityIntegrationTests(PostgresApiWebApplicationFactory factory)
    : IClassFixture<PostgresApiWebApplicationFactory> {
    [RequiresDockerFact]
    public async Task ActiveSession_FailedSaveCanRetryAndCleanupCannotReplayProcessedWindowsAsync() {
        var counter = new NotificationLookupCounter();
        await using WebApplicationFactory<Program> isolated = factory.WithWebHostBuilder(builder =>
            builder.ConfigureServices(services => services.AddDbContext<SharedPersistenceDbContext>(
                (_, options) => options.AddInterceptors(counter))));
        await using AsyncServiceScope inspection = isolated.Services.CreateAsyncScope();
        FoodDiaryDbContext db = inspection.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        await SeedActiveSessionAsync(db);
        await AssertRollbackAsync(isolated, db);

        int before = counter.Lookups;
        Assert.Equal(2, await RunSchedulerAsync(isolated));
        Assert.Equal(2, counter.Lookups - before);
        FastingOccurrence occurrence = await db.FastingOccurrences.AsNoTracking().SingleAsync();
        Assert.NotNull(occurrence.NotificationsProcessedThroughUtc);
        List<Notification> notifications = await db.Notifications.AsNoTracking().ToListAsync();
        Assert.Equal(2, notifications.Count);
        Assert.Contains(notifications, n => string.Equals(n.ReferenceId, $"fasting-check-in-reminder:{occurrence.Id.Value}:12", StringComparison.Ordinal));
        Assert.Contains(notifications, n => string.Equals(n.ReferenceId, $"fasting-completed:{occurrence.Id.Value}", StringComparison.Ordinal));

        await CompleteAndExpireAsync(isolated, db);
        int afterCleanup = counter.Lookups;
        Assert.Equal(0, await RunSchedulerAsync(isolated));
        Assert.Equal(afterCleanup, counter.Lookups);
        Assert.Empty(await db.Notifications.AsNoTracking().ToListAsync());
        Assert.Empty(await db.NotificationWebPushOutbox.AsNoTracking().ToListAsync());
    }

    private static async Task SeedActiveSessionAsync(FoodDiaryDbContext db) {
        DateTime now = DateTime.UtcNow;
        // The 12-hour check-in and 16-hour target are due. The 20-hour follow-up is still in the future.
        DateTime start = now.AddHours(-17);
        var user = User.Create($"fasting-{Guid.NewGuid():N}@example.com", "test");
        user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, now);
        user.UpdatePreferences(new UserPreferenceUpdate(pushNotificationsEnabled: true, fastingPushNotificationsEnabled: true,
            fastingCheckInReminderHours: 12, fastingCheckInFollowUpReminderHours: 20));
        var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, start);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, start, 1, 16);
        db.Users.Add(user);
        db.FastingPlans.Add(plan);
        db.FastingOccurrences.Add(occurrence);
        db.WebPushSubscriptions.Add(WebPushSubscription.Create(user.Id, "https://push.invalid/fasting", "synthetic", "synthetic"));
        await db.SaveChangesAsync();
    }

    private static async Task AssertRollbackAsync(WebApplicationFactory<Program> isolated, FoodDiaryDbContext db) {
        await db.Database.ExecuteSqlRawAsync("""
            ALTER TABLE "NotificationWebPushOutbox" ADD CONSTRAINT reject_push CHECK (false) NOT VALID
            """);
        try {
            await Assert.ThrowsAsync<DbUpdateException>(() => RunSchedulerAsync(isolated));
        } finally {
            await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "NotificationWebPushOutbox" DROP CONSTRAINT reject_push""");
        }
        Assert.Null((await db.FastingOccurrences.AsNoTracking().SingleAsync()).NotificationsProcessedThroughUtc);
        Assert.Empty(await db.Notifications.AsNoTracking().ToListAsync());
        Assert.Empty(await db.NotificationWebPushOutbox.AsNoTracking().ToListAsync());
    }

    private static async Task CompleteAndExpireAsync(WebApplicationFactory<Program> isolated, FoodDiaryDbContext db) {
        WebPushSubscription subscription = await db.WebPushSubscriptions.SingleAsync();
        int completed = 0;
        await db.NotificationWebPushOutbox.ForEachAsync(message => {
            message.RecordCompletedSubscriptions([subscription.Id.Value]);
            message.MarkProcessed(DateTime.UtcNow);
            completed++;
        });
        Assert.Equal(2, completed);
        await db.SaveChangesAsync();
        // Age only the feed. Neither the scheduler's clock nor its active session advances.
        await db.Database.ExecuteSqlAsync($"""UPDATE "Notifications" SET "CreatedOnUtc" = {DateTime.UtcNow.AddDays(-31)}""");
        var policy = new NotificationCleanupPolicy([NotificationTypes.FastingCheckInReminder, NotificationTypes.FastingCompleted],
            14, 30, 60, 90, 100);
        await using AsyncServiceScope cleanup = isolated.Services.CreateAsyncScope();
        ISender sender = cleanup.ServiceProvider.GetRequiredService<ISender>();
        Assert.Equal(2, await sender.Send(new CleanupExpiredNotificationsCommand(policy), CancellationToken.None));
        Assert.Empty(await db.NotificationWebPushOutbox.AsNoTracking().ToListAsync());
    }

    private static async Task<int> RunSchedulerAsync(WebApplicationFactory<Program> isolated) {
        await using AsyncServiceScope scope = isolated.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<ISender>().Send(new SendFastingNotificationsCommand(), CancellationToken.None);
    }

    [ExcludeFromCodeCoverage]
    private sealed class NotificationLookupCounter : DbCommandInterceptor {
        public int Lookups { get; private set; }

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default) {
            if (command.CommandText.Contains("EXISTS", StringComparison.Ordinal) &&
                command.CommandText.Contains("FROM \"Notifications\"", StringComparison.Ordinal) &&
                command.CommandText.Contains("\"ReferenceId\"", StringComparison.Ordinal)) {
                Lookups++;
            }
            return ValueTask.FromResult(result);
        }
    }
}
