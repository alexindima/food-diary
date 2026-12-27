using System.Data.Common;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Fasting.Application.Abstractions.Models;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Fasting.Infrastructure.Persistence;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Notifications.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Infrastructure.Persistence.Users;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class ReminderQueryBudgetIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task Fasting_AdvancesPastEmptyPageAndOnlyHydratesDueAggregatesAsync() {
        await using FoodDiaryDbContext owner = await databaseFixture.CreateDbContextAsync();
        DateTime now = new(2026, 12, 1, 12, 0, 0, DateTimeKind.Utc);
        var user = User.Create("fasting-scan@example.com", "hash");
        user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, now);
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, now.AddHours(-40));
        // The two independent foreign keys allow a mismatched owner. This earlier, due row
        // must neither trigger a reminder nor consume the first position in the scan.
        var other = User.Create("fasting-other@example.com", "hash");
        var foreignPlan = FastingPlan.CreateExtended(other.Id, FastingProtocol.Fast36, 36, now.AddHours(-42));
        owner.AddRange(user, plan, other, foreignPlan);
        owner.FastingOccurrences.Add(FastingOccurrence.Create(
            foreignPlan.Id, user.Id, FastingOccurrenceKind.FastDay, now.AddHours(-42), 1, 36));
        var processed = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, now.AddHours(-40), 1, 36);
        processed.AdvanceNotificationProgress(now.AddMinutes(-1));
        owner.FastingOccurrences.Add(processed);
        // The three due occurrences share the same start time, forcing an ID tie-breaker.
        for (int sequence = 2; sequence <= 4; sequence++) {
            owner.FastingOccurrences.Add(FastingOccurrence.Create(
                plan.Id, user.Id, FastingOccurrenceKind.FastDay, now.AddHours(-36), sequence, 36));
        }
        await owner.SaveChangesAsync();

        var reads = new ReadCapture();
        await using FoodDiaryDbContext worker = OpenWorker(owner, reads);
        var repository = new FastingOccurrenceRepository(worker.FastingOccurrences, new UserRelatedDataReadService(worker.Users));
        FastingNotificationPage skipped = await repository.GetNotificationPageAsync(now, after: null, 1, CancellationToken.None);
        Assert.Empty(skipped.Candidates);
        Assert.NotNull(skipped.Next);
        Assert.Equal(processed.Id, skipped.Next.Id);
        Assert.Equal(2, reads.Sql.Count);
        Assert.DoesNotContain("CheckInNotes", reads.Sql[0], StringComparison.Ordinal);
        Assert.DoesNotContain("Title", reads.Sql[0], StringComparison.Ordinal);

        reads.Sql.Clear();
        FastingNotificationPage first = await repository.GetNotificationPageAsync(now, skipped.Next, 2, CancellationToken.None);
        Assert.Equal(2, first.Candidates.Count);
        Assert.Equal(3, reads.Sql.Count);
        Assert.NotNull(first.Next);
        FastingNotificationPage last = await repository.GetNotificationPageAsync(now, first.Next, 2, CancellationToken.None);
        Assert.Single(last.Candidates);
        Assert.Equal(3, first.Candidates.Concat(last.Candidates).Select(item => item.Occurrence.Id).Distinct().Count());
        Assert.Null(last.Next);
        Assert.Empty(worker.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task PersonalReminders_UseSingleBoundedHistoryLookupAndSubscriptionExistsAsync() {
        await using FoodDiaryDbContext owner = await databaseFixture.CreateDbContextAsync();
        DateTime now = new(2026, 12, 1, 12, 0, 0, DateTimeKind.Utc);
        var user = User.Create("reminder-lookup@example.com", "hash");
        var expired = User.Create("reminder-expired@example.com", "hash");
        owner.AddRange(user, expired,
            Notification.Create(user.Id, NotificationTypes.MealReminder, "{}", "2026-12-01"),
            Notification.Create(expired.Id, NotificationTypes.MealReminder, "{}", "2026-12-01"),
            WebPushSubscription.Create(user.Id, "https://push.example.com/current", "key", "auth"),
            WebPushSubscription.Create(expired.Id, "https://push.example.com/expired", "key", "auth", now));
        await owner.SaveChangesAsync();

        var reads = new ReadCapture();
        await using FoodDiaryDbContext worker = OpenWorker(owner, reads);
        var history = new NotificationRepository(worker.Notifications, TimeProvider.System);
        var key = new PersonalReminderKey(user.Id, NotificationTypes.MealReminder, "2026-12-01");
        var candidates = new List<PersonalReminderKey> { key, new(expired.Id, NotificationTypes.WeightReminder, "2026-11-30") };
        while (candidates.Count < 256) {
            candidates.Add(key with { UserId = UserId.New() });
        }
        IReadOnlySet<PersonalReminderKey> found = await history.GetExistingAsync(candidates, CancellationToken.None);
        Assert.Equal(key, Assert.Single(found));
        Assert.DoesNotContain("PayloadJson", Assert.Single(reads.Sql), StringComparison.Ordinal);

        reads.Sql.Clear();
        var subscriptions = new WebPushSubscriptionRepository(worker.WebPushSubscriptions);
        Assert.True(await subscriptions.HasActiveAsync(user.Id, now, CancellationToken.None));
        Assert.False(await subscriptions.HasActiveAsync(expired.Id, now, CancellationToken.None));
        Assert.Equal(2, reads.Sql.Count);
        Assert.All(reads.Sql, sql => Assert.Contains("EXISTS", sql, StringComparison.OrdinalIgnoreCase));
        Assert.Empty(worker.ChangeTracker.Entries());
    }

    private static FoodDiaryDbContext OpenWorker(FoodDiaryDbContext owner, ReadCapture capture) =>
        new(new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(owner.Database.GetConnectionString()!)
            .AddInterceptors(capture).Options);

    [ExcludeFromCodeCoverage]
    private sealed class ReadCapture : DbCommandInterceptor {
        public List<string> Sql { get; } = [];

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default) {
            Sql.Add(command.CommandText);
            return ValueTask.FromResult(result);
        }
    }
}
