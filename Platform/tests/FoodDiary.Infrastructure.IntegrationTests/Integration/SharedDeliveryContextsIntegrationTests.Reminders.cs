using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Application.Commands.SendClientTaskReminders;
using FoodDiary.Modules.Dietologist.Contracts.Commands.SendClientTaskReminders;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Infrastructure.Persistence.Recommendations;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Services;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Notifications.Infrastructure.Persistence;
using FoodDiary.Modules.Notifications.Infrastructure.Services;
using FoodDiary.Modules.Notifications.PersistenceModel;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.WeeklyGoals.Application.Common;
using FoodDiary.Modules.WeeklyGoals.Domain.Entities;
using FoodDiary.Modules.WeeklyGoals.Domain.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;
using WebPush;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedDeliveryContextsIntegrationTests {
    [RequiresDockerTheory]
    [InlineData("active")]
    [InlineData("revoked")]
    [InlineData("renewed")]
    public async Task ClientTaskReminder_RequiresTheOriginalActiveRelationshipAsync(string state) {
        await using FoodDiaryDbContext owner = await databaseFixture.CreateDbContextAsync();
        var specialist = User.Create("specialist-reminder@example.com", "hash");
        var user = User.Create("task-reminder@example.com", "hash");
        DateTime start = DateTime.UtcNow;
        user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, start);
        var invitation = DietologistInvitation.Create(user.Id, specialist.Email!, "test-token-hash", start.AddDays(1), DietologistPermissions.AllEnabled);
        invitation.Accept(specialist.Id);
        var task = ClientTask.Create(specialist.Id, user.Id, "Measure", details: null, start.AddHours(25), invitation.Id);
        owner.AddRange(user, specialist, invitation, task);
        await owner.SaveChangesAsync();
        if (state is not "active") {
            invitation.Revoke();
            await owner.SaveChangesAsync();
        }
        if (state is "renewed") {
            var next = DietologistInvitation.Create(user.Id, specialist.Email!, "new-token-hash", start.AddDays(1), DietologistPermissions.AllEnabled);
            next.Accept(specialist.Id);
            owner.AddRange(next, ClientTask.Create(specialist.Id, user.Id, "New task", details: null, start.AddHours(24), next.Id));
            await owner.SaveChangesAsync();
        }

        int expected = state is "revoked" ? 0 : 1;
        await using FoodDiaryDbContext worker = databaseFixture.CreateDbContext(owner.Database.GetConnectionString()!);
        var tasks = new ClientTaskRepository(worker.ClientTasks);
        var writer = new NotificationWriter(new NotificationRepository(worker.Notifications, TimeProvider.System),
            Substitute.For<INotificationWebPushOutbox>(), Substitute.For<IWebPushDeliveryAudienceService>(), TimeProvider.System);
        await using (IDbContextTransaction tx = await worker.Database.BeginTransactionAsync()) {
            var handler = new SendClientTaskRemindersCommandHandler(tasks, writer, TimeProvider.System);
            int sent = await handler.Handle(new SendClientTaskRemindersCommand(start.AddHours(1)), CancellationToken.None);
            Assert.Equal(expected, sent);
            await worker.SaveChangesAsync();
            await tx.CommitAsync();
        }
        Assert.Equal(expected, await owner.Notifications.AsNoTracking().CountAsync(n => n.UserId == user.Id && n.Type == NotificationTypes.ClientTaskDueSoon));
        ClientTask actual = await owner.ClientTasks.AsNoTracking().SingleAsync(t => t.Id == task.Id);
        Assert.Equal(ClientTaskStatus.Open, actual.Status);
        Assert.Equal(state is "active", actual.DueReminderSentAtUtc.HasValue);
        Assert.Equal(expected, await owner.ClientTasks.AsNoTracking().CountAsync(row => row.DueReminderSentAtUtc != null));
    }

    [RequiresDockerTheory]
    [InlineData("current")]
    [InlineData("legacy")]
    [InlineData("disabled")]
    [InlineData("rescheduled")]
    [InlineData("retry")]
    public async Task WeeklyPush_RevalidatesTheOccurrenceOnEveryAttemptAsync(string state) {
        await using FoodDiaryDbContext owner = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("weekly-reminder@example.com", "hash");
        DateTime sent = DateTime.UtcNow.AddMinutes(-2);
        // Keep local time in the same day even when the test runs immediately after UTC midnight.
        int offset = sent.Hour < 12 ? 360 : -360;
        DateTime local = sent.AddMinutes(offset);
        DateTime monday = local.Date.AddDays(-(((int)local.DayOfWeek + 6) % 7));
        int minutes = (local.Hour * 60) + local.Minute;
        var goal = WeeklyGoal.Create(user.Id, monday, WeeklyGoalType.DiaryLogging, 5, reminderEnabled: true, minutes, offset);
        DateOnly? due = goal.GetDueReminderDate(sent);
        Assert.NotNull(due);
        var intent = NotificationIntent.WeeklyGoalReminder(state is "legacy"
            ? goal.Id.Value.ToString()
            : WeeklyGoalPushEligibility.Reference(goal, due.Value));
        var notification = Notification.Create(user.Id, intent.Type, intent.PayloadJson, intent.ReferenceId);
        var message = NotificationWebPushOutboxMessage.Create(notification.Id, sent);
        goal.MarkReminderSent(due.Value, sent);
        owner.AddRange(user, goal, notification, message,
            WebPushSubscription.Create(user.Id, "https://example.invalid/device", PushTestKeys.PublicKey, PushTestKeys.Auth));
        await owner.SaveChangesAsync();
        if (state is "disabled") {
            goal.Update(5, reminderEnabled: false, reminderTimeMinutes: null, timeZoneOffsetMinutes: null, DateTime.UtcNow);
            await owner.SaveChangesAsync();
        } else if (state is "rescheduled") {
            goal.Update(5, reminderEnabled: true, minutes - 1, offset, DateTime.UtcNow);
            goal.MarkReminderSent(due.Value, DateTime.UtcNow);
            await owner.SaveChangesAsync();
        }

        await using FoodDiaryDbContext worker = databaseFixture.CreateDbContext(owner.Database.GetConnectionString()!);
        IWebPushClientAdapter client = Substitute.For<IWebPushClientAdapter>();
        int count = 0;
        client.SendNotificationAsync(Arg.Any<PushSubscription>(), Arg.Any<string>(), Arg.Any<VapidDetails>(), Arg.Any<CancellationToken>())
            .Returns(_ => {
                count++;
                return state is "retry" ? Task.FromException(new HttpRequestException("Temporary outage")) : Task.CompletedTask;
            });
        IServiceCollection services = CreateWebPushServices(worker);
        services.AddScoped<IWebPushNotificationSender>(provider => CreateWebPushSender(user,
            provider.GetRequiredService<IWebPushSubscriptionReadRepository>(), provider.GetRequiredService<IWebPushSubscriptionCleanup>(), client));
        await using ServiceProvider provider = services.BuildServiceProvider();
        INotificationWebPushOutboxProcessor processor = provider.GetRequiredService<INotificationWebPushOutboxProcessor>();
        DateTime? firstAttempt = null;
        if (state is "retry") {
            await processor.ProcessDueAsync(1);
            Assert.Equal(1, count);
            NotificationWebPushOutboxMessage failed = await owner.NotificationWebPushOutbox.AsNoTracking().SingleAsync();
            Assert.Null(failed.ProcessedOnUtc);
            firstAttempt = failed.LastAttemptOnUtc;
            Assert.NotNull(firstAttempt);
            goal.Update(5, reminderEnabled: false, reminderTimeMinutes: null, timeZoneOffsetMinutes: null, DateTime.UtcNow);
            await owner.SaveChangesAsync();
            await owner.NotificationWebPushOutbox.Where(row => row.Id == message.Id)
                .ExecuteUpdateAsync(update => update.SetProperty(row => row.NextAttemptOnUtc, sent));
        }
        Assert.Equal(1, await processor.ProcessDueAsync(1));
        Assert.Equal(state is "current" or "retry" ? 1 : 0, count);
        NotificationWebPushOutboxMessage result = await owner.NotificationWebPushOutbox.AsNoTracking().SingleAsync();
        Assert.NotNull(result.ProcessedOnUtc);
        if (state is "current") {
            Assert.NotNull(result.LastAttemptOnUtc);
        } else {
            Assert.Equal(firstAttempt, result.LastAttemptOnUtc);
        }
        Assert.Single(await owner.Notifications.AsNoTracking().ToListAsync());
    }
}
