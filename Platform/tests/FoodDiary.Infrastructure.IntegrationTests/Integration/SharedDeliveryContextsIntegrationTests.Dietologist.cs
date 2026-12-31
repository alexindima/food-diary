using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Email.PersistenceModel;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Commands.CancelClientTask;
using FoodDiary.Modules.Dietologist.Application.Commands.ChangeClientTaskStatus;
using FoodDiary.Modules.Dietologist.Application.Commands.CreateClientTask;
using FoodDiary.Modules.Dietologist.Application.Commands.SendClientTaskReminders;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Contracts.Commands.SendClientTaskReminders;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Infrastructure.Persistence.Recommendations;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Application.Services;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Notifications.Infrastructure.Persistence;
using FoodDiary.Modules.Notifications.PersistenceModel;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedDeliveryContextsIntegrationTests {
    [RequiresDockerTheory]
    [InlineData("current")]
    [InlineData("revoked")]
    [InlineData("completed")]
    [InlineData("reopened")]
    [InlineData("rescheduled")]
    [InlineData("retry")]
    public async Task ClientTaskPush_RechecksTaskAndRelationshipBeforeEachAttemptAsync(string state) {
        await using FoodDiaryDbContext owner = await databaseFixture.CreateDbContextAsync();
        DateTime now = DateTime.UtcNow;
        var specialist = User.Create("specialist@example.com", "hash");
        var client = User.Create("client@example.com", "hash");
        client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, now);
        var invitation = DietologistInvitation.Create(client.Id, specialist.Email!, "token", now.AddDays(1), DietologistPermissions.AllEnabled);
        invitation.Accept(specialist.Id);
        var task = ClientTask.Create(specialist.Id, client.Id, "Measure", details: null, now.AddHours(12), invitation.Id);
        owner.AddRange(client, specialist, invitation, task);
        await owner.SaveChangesAsync();
        var writer = new NotificationWriter(new NotificationRepository(owner.Notifications, TimeProvider.System),
            Substitute.For<INotificationWebPushOutbox>(), Substitute.For<IWebPushDeliveryAudienceService>(), TimeProvider.System);
        await using (IDbContextTransaction tx = await owner.Database.BeginTransactionAsync()) {
            var handler = new SendClientTaskRemindersCommandHandler(new ClientTaskRepository(owner.ClientTasks), writer, TimeProvider.System);
            Assert.Equal(1, await handler.Handle(new SendClientTaskRemindersCommand(now), CancellationToken.None));
            await owner.SaveChangesAsync();
            await tx.CommitAsync();
        }

        // Feed reminders are push-optional. Queue this occurrence explicitly, preserving the producer's reference.
        Notification notification = await owner.Notifications.AsNoTracking().SingleAsync();
        Assert.NotNull(notification.ReferenceId);
        var message = NotificationWebPushOutboxMessage.Create(notification.Id, now);
        owner.Add(message);
        await owner.SaveChangesAsync();
        if (state is "revoked") {
            invitation.Revoke();
        } else if (state is "completed" or "reopened") {
            task.Complete();
            if (state is "reopened") {
                task.Reopen();
            }
        } else if (state is "rescheduled") {
            await owner.ClientTasks.Where(t => t.Id == task.Id).ExecuteUpdateAsync(set =>
                set.SetProperty(t => t.DueAtUtc, now.AddHours(11)));
        }
        await owner.SaveChangesAsync();

        await using FoodDiaryDbContext worker = databaseFixture.CreateDbContext(owner.Database.GetConnectionString()!);
        IWebPushNotificationSender sender = Substitute.For<IWebPushNotificationSender>();
        int sends = 0;
        sender.SendBatchAsync(Arg.Any<Notification>(), Arg.Any<IReadOnlySet<Guid>>(), Arg.Any<CancellationToken>())
            .Returns(_ => {
                sends++;
                return state is "retry"
                    ? Task.FromException<WebPushDeliveryOutcome>(new HttpRequestException("Temporary outage"))
                    : Task.FromResult(WebPushDeliveryOutcome.Skipped);
            });
        await using ServiceProvider provider = CreateWebPushServices(worker).AddSingleton(sender).BuildServiceProvider();
        INotificationWebPushOutboxProcessor processor = provider.GetRequiredService<INotificationWebPushOutboxProcessor>();
        DateTime? firstAttempt = null;
        if (state is "retry") {
            await processor.ProcessDueAsync(1);
            Assert.Equal(1, sends);
            NotificationWebPushOutboxMessage failed = await owner.NotificationWebPushOutbox.AsNoTracking().SingleAsync();
            Assert.Null(failed.ProcessedOnUtc);
            firstAttempt = failed.LastAttemptOnUtc;
            Assert.NotNull(firstAttempt);
            invitation.Revoke();
            await owner.SaveChangesAsync();
            await owner.NotificationWebPushOutbox.Where(row => row.Id == message.Id)
                .ExecuteUpdateAsync(set => set.SetProperty(row => row.NextAttemptOnUtc, now));
        }
        Assert.Equal(1, await processor.ProcessDueAsync(1));
        Assert.Equal(state is "current" or "retry" ? 1 : 0, sends);
        NotificationWebPushOutboxMessage result = await owner.NotificationWebPushOutbox.AsNoTracking().SingleAsync();
        Assert.NotNull(result.ProcessedOnUtc);
        if (state is "current") {
            Assert.NotNull(result.LastAttemptOnUtc);
        } else {
            Assert.Equal(firstAttempt, result.LastAttemptOnUtc);
        }
        Assert.Single(await owner.Notifications.AsNoTracking().ToListAsync());
    }

    [RequiresDockerFact]
    public async Task ClientTask_AfterReconnectionNeitherPartyCanMutateEarlierTasksAsync() {
        await using FoodDiaryDbContext owner = await databaseFixture.CreateDbContextAsync();
        var specialist = User.Create("specialist@example.com", "hash");
        var client = User.Create("client@example.com", "hash");
        DateTime expiry = DateTime.UtcNow.AddDays(1);
        var first = DietologistInvitation.Create(client.Id, specialist.Email!, "first", expiry, DietologistPermissions.AllEnabled);
        first.Accept(specialist.Id);
        owner.AddRange(client, specialist, first);
        await owner.SaveChangesAsync();
        DbContextOptions<DietologistDbContext> options = new DbContextOptionsBuilder<DietologistDbContext>()
            .UseNpgsql(owner.Database.GetConnectionString()).Options;
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        INotificationWriter writer = Substitute.For<INotificationWriter>();
        await using (var context = new DietologistDbContext(options)) {
            await using IDbContextTransaction tx = await context.Database.BeginTransactionAsync();
            var invitations = new DietologistInvitationRepository(context);
            var tasks = new ClientTaskRepository(context.ClientTasks);
            var create = new CreateClientTaskCommandHandler(
                tasks, invitations, new RecommendationRepository(context.Recommendations), access, writer,
                Substitute.For<IUserCalendarProfileReadService>(), TimeProvider.System);
            Result<ClientTaskModel> created = await create.Handle(
                new CreateClientTaskCommand(specialist.Id.Value, client.Id.Value, "Measure", Details: null, DueAtUtc: null), CancellationToken.None);
            Assert.True(created.IsSuccess);
            await context.SaveChangesAsync();
            await tx.CommitAsync();
        }
        ClientTask task = await owner.ClientTasks.SingleAsync();
        Assert.Equal(first.Id, task.InvitationId);
        task.Complete();
        first.Revoke();
        await owner.SaveChangesAsync();
        var second = DietologistInvitation.Create(client.Id, specialist.Email!, "second", expiry, DietologistPermissions.AllEnabled);
        second.Accept(specialist.Id);
        owner.Add(second);
        await owner.SaveChangesAsync();
        writer.ClearReceivedCalls();

        await using (var context = new DietologistDbContext(options)) {
            await using IDbContextTransaction tx = await context.Database.BeginTransactionAsync();
            var invitations = new DietologistInvitationRepository(context);
            var tasks = new ClientTaskRepository(context.ClientTasks);
            var change = new ChangeClientTaskStatusCommandHandler(tasks, invitations, access, writer, TimeProvider.System,
                Substitute.For<IClientTaskMealReader>(), Substitute.For<IUserCalendarProfileReadService>());
            var cancel = new CancelClientTaskCommandHandler(tasks, invitations, access, writer, TimeProvider.System,
                Substitute.For<IUserCalendarProfileReadService>());
            Result<ClientTaskModel> reopened = await change.Handle(new ChangeClientTaskStatusCommand(client.Id.Value, task.Id.Value, "Open"), CancellationToken.None);
            Result<ClientTaskModel> cancelled = await cancel.Handle(new CancelClientTaskCommand(specialist.Id.Value, task.Id.Value), CancellationToken.None);
            Assert.Equal(DietologistErrors.AccessDenied.Code, reopened.Error.Code);
            Assert.Equal(DietologistErrors.AccessDenied.Code, cancelled.Error.Code);
            await context.SaveChangesAsync();
            await tx.CommitAsync();
        }
        await writer.DidNotReceiveWithAnyArgs().AddAsync(default!);
        Assert.Equal(ClientTaskStatus.Completed, (await owner.ClientTasks.AsNoTracking().SingleAsync()).Status);
    }

    [RequiresDockerTheory]
    [InlineData("current")]
    [InlineData("revoked")]
    [InlineData("expired")]
    [InlineData("recipient")]
    [InlineData("legacy")]
    [InlineData("retry")]
    public async Task InvitationEmail_RechecksPendingInvitationBeforeEachAttemptAsync(string state) {
        await using FoodDiaryDbContext owner = await databaseFixture.CreateDbContextAsync();
        var client = User.Create("client@example.com", "hash");
        DateTime sent = DateTime.UtcNow.AddMinutes(-2);
        var invitation = DietologistInvitation.Create(client.Id, "specialist@example.com", "first",
            state is "expired" ? sent : sent.AddDays(1), DietologistPermissions.AllEnabled);
        var message = EmailOutboxMessage.Create(new EmailMessage("sender@example.com", "FoodDiary",
            [state is "recipient" ? "other@example.com" : invitation.DietologistEmail], "Invitation", "Private client name", TextBody: null,
            Purpose: IInvitationEmailEligibility.Purpose,
            CorrelationId: state is "legacy" ? null : invitation.Id.Value.ToString("N")), sent);
        owner.AddRange(client, invitation, message);
        await owner.SaveChangesAsync();
        if (state is "revoked") {
            invitation.Revoke();
            await owner.SaveChangesAsync();
        }

        await using FoodDiaryDbContext worker = databaseFixture.CreateDbContext(owner.Database.GetConnectionString()!);
        IEmailTransport transport = Substitute.For<IEmailTransport>();
        var sentMessages = new List<EmailMessage>();
        transport.SendAsync(Arg.Any<EmailMessage>(), Arg.Any<CancellationToken>()).Returns(call => {
            sentMessages.Add(call.Arg<EmailMessage>());
            return state is "retry" ? Task.FromException(new HttpRequestException("Temporary outage")) : Task.CompletedTask;
        });
        await using ServiceProvider provider = CreateWebPushServices(worker).AddSingleton(transport).BuildServiceProvider();
        IEmailOutboxProcessor processor = provider.GetRequiredService<IEmailOutboxProcessor>();
        if (state is "retry") {
            await processor.ProcessDueAsync(1);
            Assert.Single(sentMessages);
            EmailOutboxMessage failed = await owner.EmailOutbox.AsNoTracking().SingleAsync();
            Assert.Null(failed.ProcessedOnUtc);
            Assert.Equal(message.CorrelationId, failed.CorrelationId);
            invitation.Revoke();
            await owner.SaveChangesAsync();
            await owner.EmailOutbox.Where(row => row.Id == message.Id)
                .ExecuteUpdateAsync(set => set.SetProperty(row => row.NextAttemptOnUtc, sent));
        }
        Assert.Equal(1, await processor.ProcessDueAsync(1));
        Assert.Equal(state is "current" or "retry" ? 1 : 0, sentMessages.Count);
        Assert.All(sentMessages, email => Assert.Null(email.CorrelationId));
        EmailOutboxMessage result = await owner.EmailOutbox.AsNoTracking().SingleAsync();
        Assert.NotNull(result.ProcessedOnUtc);
        Assert.Null(result.CorrelationId);
        Assert.Empty(result.HtmlBody);
    }
}
