using System.Data.Common;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Fasting.Contracts.Commands.SendFastingNotifications;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Fasting.Domain.Enums;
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
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class FastingNotificationConcurrencyTests(PostgresApiWebApplicationFactory factory)
    : IClassFixture<PostgresApiWebApplicationFactory> {
    [RequiresDockerFact]
    public async Task ActiveSession_ConcurrentCheckInAndExtensionDiscardStaleNotificationsAsync() {
        var clock = new SchedulerClock();
        var race = new BeforeNotificationLookup();
        await using WebApplicationFactory<Program> isolated = factory.WithWebHostBuilder(builder =>
            builder.ConfigureServices(services => {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(clock);
                services.AddDbContext<SharedPersistenceDbContext>((_, options) => options.AddInterceptors(race));
            }));
        await using AsyncServiceScope userScope = isolated.Services.CreateAsyncScope();
        FoodDiaryDbContext db = userScope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        FastingOccurrence occurrence = await SeedSessionAsync(db, clock.Now.UtcDateTime);

        clock.Now = clock.Now.AddHours(12);
        race.BeforeLookup = async token => {
            DateTime now = clock.Now.UtcDateTime;
            occurrence.UpdateCheckIn(3, 3, 3, [], checkInNotes: null, now);
            db.FastingCheckIns.Add(FastingCheckIn.Create(occurrence.Id, occurrence.UserId, 3, 3, 3, [], notes: null, now));
            await db.SaveChangesAsync(token);
        };
        await AssertStaleBatchRejectedAsync(isolated, db);
        Assert.Single(await db.FastingCheckIns.AsNoTracking().ToListAsync());

        clock.Now = clock.Now.AddHours(12);
        race.BeforeLookup = async token => {
            occurrence.Extend(6);
            await db.SaveChangesAsync(token);
        };
        await AssertStaleBatchRejectedAsync(isolated, db);
        Assert.Equal(30, (await db.FastingOccurrences.AsNoTracking().SingleAsync()).TargetHours);

        clock.Now = clock.Now.AddHours(6);
        Assert.Equal(1, await RunSchedulerAsync(isolated));
        Assert.Equal(0, await RunSchedulerAsync(isolated));
        string firstTarget = $"fasting-completed:{occurrence.Id.Value}:1";
        Assert.Equal(firstTarget, (await db.Notifications.AsNoTracking().SingleAsync()).ReferenceId);
        Assert.Single(await db.NotificationWebPushOutbox.AsNoTracking().ToListAsync());

        // Extending again after delivery creates a distinct target, including in the push outbox.
        await db.Entry(occurrence).ReloadAsync();
        occurrence.Extend(1);
        await db.SaveChangesAsync();
        clock.Now = clock.Now.AddHours(1);
        Assert.Equal(1, await RunSchedulerAsync(isolated));
        Assert.Equal(0, await RunSchedulerAsync(isolated));
        string secondTarget = $"fasting-completed:{occurrence.Id.Value}:2";
        Assert.Equal([firstTarget, secondTarget],
            await db.Notifications.AsNoTracking().OrderBy(row => row.ReferenceId).Select(row => row.ReferenceId).ToListAsync(),
            StringComparer.Ordinal);
        Assert.Equal(2, await db.NotificationWebPushOutbox.CountAsync());
    }

    private static async Task<FastingOccurrence> SeedSessionAsync(FoodDiaryDbContext db, DateTime start) {
        var user = User.Create($"fasting-{Guid.NewGuid():N}@example.com", "test");
        user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, start);
        user.UpdatePreferences(new UserPreferenceUpdate(pushNotificationsEnabled: true, fastingPushNotificationsEnabled: true));
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast24, 24, start);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, start, 1, 24);
        db.Users.Add(user);
        db.FastingPlans.Add(plan);
        db.FastingOccurrences.Add(occurrence);
        db.WebPushSubscriptions.Add(WebPushSubscription.Create(user.Id, "https://push.invalid/fasting", "synthetic", "synthetic"));
        await db.SaveChangesAsync();
        return occurrence;
    }

    private static async Task AssertStaleBatchRejectedAsync(WebApplicationFactory<Program> isolated, FoodDiaryDbContext db) {
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => RunSchedulerAsync(isolated));
        Assert.Equal(0, await RunSchedulerAsync(isolated));
        Assert.Null((await db.FastingOccurrences.AsNoTracking().SingleAsync()).NotificationsProcessedThroughUtc);
        Assert.Empty(await db.Notifications.AsNoTracking().ToListAsync());
        Assert.Empty(await db.NotificationWebPushOutbox.AsNoTracking().ToListAsync());
    }

    private static async Task<int> RunSchedulerAsync(WebApplicationFactory<Program> isolated) {
        await using AsyncServiceScope scope = isolated.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<ISender>().Send(new SendFastingNotificationsCommand(), CancellationToken.None);
    }

    [ExcludeFromCodeCoverage]
    private sealed class SchedulerClock : TimeProvider {
        public DateTimeOffset Now { get; set; } = new(2026, 11, 1, 0, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
    }

    [ExcludeFromCodeCoverage]
    private sealed class BeforeNotificationLookup : DbCommandInterceptor {
        public Func<CancellationToken, Task>? BeforeLookup { get; set; }

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default) {
            // The scheduler already built the candidate. Commit the user edit in a different context.
            if (BeforeLookup is { } edit && command.CommandText.Contains("FROM \"Notifications\"", StringComparison.Ordinal) &&
                command.CommandText.Contains("\"ReferenceId\"", StringComparison.Ordinal)) {
                BeforeLookup = null;
                await edit(cancellationToken);
            }
            return result;
        }
    }
}
