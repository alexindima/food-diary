using System.Net;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Mediator;
using FoodDiary.Modules.Dietologist.Contracts.Commands.SendClientTaskReminders;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Presentation.Mappings;
using FoodDiary.Modules.Dietologist.Presentation.Requests;
using FoodDiary.Modules.Dietologist.Presentation.Responses;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class ClientTaskReminderConcurrencyTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    [ExcludeFromCodeCoverage]
    private sealed class FrozenClock(DateTimeOffset now) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => now;
    }

    [RequiresDockerFact]
    public async Task ClientProfile_CountsOnlyCurrentTasksAndRequiresTheOpenRevisionToCancelAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        await using FoodDiaryDbContext db = TransactionWait.CreateWriter(scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>());
        var owner = User.Create($"owner-{Guid.NewGuid():N}@example.com", "hash");
        var client = User.Create($"client-{Guid.NewGuid():N}@example.com", "hash");
        client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        client.SetTimeZone("Asia/Tokyo");
        client.UpdatePersonalInfo(firstName: "Anna");
        DateTime expiry = DateTime.UtcNow.AddDays(1);
        var earlier = DietologistInvitation.Create(client.Id, owner.Email!, Guid.NewGuid().ToString("N"), expiry, DietologistPermissions.AllEnabled);
        earlier.Accept(owner.Id);
        var obsolete = ClientTask.Create(owner.Id, client.Id, "Earlier", details: null, dueAtUtc: null, invitationId: earlier.Id);
        earlier.Revoke();
        var current = DietologistInvitation.Create(client.Id, owner.Email!, Guid.NewGuid().ToString("N"), expiry, DietologistPermissions.AllEnabled);
        current.Accept(owner.Id);
        var open = ClientTask.Create(owner.Id, client.Id, "Open", details: null, dueAtUtc: null, invitationId: current.Id);
        var done = ClientTask.Create(owner.Id, client.Id, "Done", details: null, dueAtUtc: null, invitationId: current.Id);
        var cancelled = ClientTask.Create(owner.Id, client.Id, "Cancelled", details: null, dueAtUtc: null, invitationId: current.Id);
        done.Complete();
        cancelled.Cancel();
        db.AddRange(owner, client, earlier, obsolete, current, open, done, cancelled);
        await db.SaveChangesAsync();

        using HttpClient browser = factory.CreateClient();
        browser.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        browser.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, owner.Id.Value.ToString());
        browser.DefaultRequestHeaders.Add(TestAuthenticationHandler.RoleHeader, RoleNames.Dietologist);
        string url = $"/api/v1/dietologist/clients/{client.Id.Value}";
        ClientProfileHttpResponse? profile = await browser.GetFromJsonAsync<ClientProfileHttpResponse>(url);
        Assert.NotNull(profile);
        Assert.Null(profile.LatestReply);
        Assert.NotNull(profile.TaskPreview);
        Assert.Equal([open.Id.Value, done.Id.Value], profile.TaskPreview.Select(task => task.Id));
        Assert.Multiple(
            () => Assert.Equal(current.Id.Value, profile.Client.InvitationId),
            () => Assert.Equal("Anna", profile.Client.FirstName),
            () => Assert.Equal("Asia/Tokyo", profile.TimeZoneId),
            () => Assert.NotEqual(default, profile.CalendarToday),
            () => Assert.Equal(1, profile.OpenTaskCount),
            () => Assert.Equal(1, profile.CompletedTaskCount));

        string cancelUrl = $"/api/v1/dietologist/clients/tasks/{done.Id.Value}/cancel";
        using HttpResponseMessage completed = await browser.PutAsJsonAsync(cancelUrl, new CancelClientTaskHttpRequest(done.StatusChangedAtUtc));
        Assert.Equal(HttpStatusCode.Conflict, completed.StatusCode);
        done.Reopen();
        current.UpdatePermissions(current.GetPermissions() with { ShareProfile = false });
        await db.SaveChangesAsync();
        using HttpResponseMessage stale = await browser.PutAsJsonAsync(cancelUrl, new CancelClientTaskHttpRequest(ExpectedStatusChangedAtUtc: null));
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        using HttpResponseMessage accepted = await browser.PutAsJsonAsync(cancelUrl, new CancelClientTaskHttpRequest(done.StatusChangedAtUtc));
        Assert.Equal(HttpStatusCode.OK, accepted.StatusCode);
        ClientProfileHttpResponse? restricted = await browser.GetFromJsonAsync<ClientProfileHttpResponse>(url);
        Assert.NotNull(restricted);
        Assert.Multiple(
            () => Assert.Null(restricted.Client.FirstName),
            () => Assert.Null(restricted.TimeZoneId),
            () => Assert.Equal(1, restricted.OpenTaskCount),
            () => Assert.Equal(0, restricted.CompletedTaskCount));

        current.Revoke();
        await db.SaveChangesAsync();
        using HttpResponseMessage revoked = await browser.GetAsync(url);
        Assert.Equal(HttpStatusCode.Forbidden, revoked.StatusCode);
    }

    [RequiresDockerFact]
    public async Task ClientProfile_PrioritizesCurrentUrgentTasksAndUnreadClientRepliesAcrossPagesAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        await using FoodDiaryDbContext db = TransactionWait.CreateWriter(scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>());
        var owner = User.Create($"owner-{Guid.NewGuid():N}@example.com", "hash");
        var client = User.Create($"client-{Guid.NewGuid():N}@example.com", "hash");
        DateTime now = DateTime.UtcNow;
        client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, now);
        var previous = DietologistInvitation.Create(client.Id, owner.Email!, Guid.NewGuid().ToString("N"), now.AddDays(1), DietologistPermissions.AllEnabled);
        previous.Accept(owner.Id);
        var archived = Recommendation.Create(owner.Id, client.Id, "Earlier", previous.Id);
        previous.Revoke();
        var current = DietologistInvitation.Create(client.Id, owner.Email!, Guid.NewGuid().ToString("N"), now.AddDays(1), DietologistPermissions.AllEnabled);
        current.Accept(owner.Id);
        var urgent = Recommendation.Create(owner.Id, client.Id, "Breakfast", current.Id);
        var question = RecommendationComment.Create(urgent.Id, client.Id, "Please clarify");
        var latest = Recommendation.Create(owner.Id, client.Id, "Lunch", current.Id);
        var seen = RecommendationComment.Create(latest.Id, client.Id, "Understood");
        latest.MarkClientReplyAsRead(seen.Id);
        var response = RecommendationComment.Create(urgent.Id, owner.Id, "Thank you");
        var overdue = ClientTask.Create(owner.Id, client.Id, "Overdue", details: null, now.AddDays(-1), current.Id, urgent.Id);
        // This fixture shares a database with the reminder workers. Keep preview data outside their 24-hour window.
        var upcoming = ClientTask.Create(owner.Id, client.Id, "Upcoming", details: null, now.AddDays(3), current.Id, urgent.Id);
        var undated = ClientTask.Create(owner.Id, client.Id, "Undated", details: null, dueAtUtc: null, current.Id);
        db.AddRange(owner, client, previous, archived, RecommendationComment.Create(archived.Id, client.Id, "Archived"),
            ClientTask.Create(owner.Id, client.Id, "Previous", details: null, now.AddDays(-2), previous.Id, archived.Id),
            current, urgent, question, latest, seen, response, overdue, upcoming, undated);
        db.Entry(overdue).Property(task => task.CreatedOnUtc).CurrentValue = now.AddDays(-2);
        db.Entry(question).Property(c => c.CreatedOnUtc).CurrentValue = now.AddHours(-3);
        db.Entry(seen).Property(c => c.CreatedOnUtc).CurrentValue = now.AddHours(-2);
        db.Entry(response).Property(c => c.CreatedOnUtc).CurrentValue = now.AddHours(-1);
        for (int index = 0; index < 25; index++) {
            var closed = ClientTask.Create(owner.Id, client.Id, "Done", details: null, dueAtUtc: null, current.Id);
            closed.Complete();
            db.AddRange(closed, Recommendation.Create(owner.Id, client.Id, "Newer advice", current.Id));
        }
        await db.SaveChangesAsync();

        using HttpClient browser = factory.CreateClient();
        browser.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        browser.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, owner.Id.Value.ToString());
        browser.DefaultRequestHeaders.Add(TestAuthenticationHandler.RoleHeader, RoleNames.Dietologist);
        string url = $"/api/v1/dietologist/clients/{client.Id.Value}";
        ClientProfileHttpResponse? profile = await browser.GetFromJsonAsync<ClientProfileHttpResponse>(url);
        Assert.NotNull(profile);
        Assert.NotNull(profile.TaskPreview);
        Assert.Equal([overdue.Id.Value, upcoming.Id.Value, undated.Id.Value], profile.TaskPreview.Select(task => task.Id));
        Assert.Equal(urgent.Id.Value, profile.TaskPreview[0].RecommendationId);
        Assert.Equal(urgent.Id.Value, profile.LatestReply?.Id);
        Assert.True(profile.LatestReply?.HasUnreadReplies);
        Assert.Equal(question.Text, profile.LatestReply?.LastClientReplyText);
        Assert.Equal(response.Text, profile.LatestReply?.LastCommentText);

        string filter = $"{url}/tasks?recommendationId={urgent.Id.Value}&limit=1";
        Assert.Equal(upcoming.Id.Value, Assert.Single((await browser.GetFromJsonAsync<ClientTaskHttpResponse[]>($"{filter}&page=1"))!).Id);
        Assert.Equal(overdue.Id.Value, Assert.Single((await browser.GetFromJsonAsync<ClientTaskHttpResponse[]>($"{filter}&page=2"))!).Id);
        Assert.Empty((await browser.GetFromJsonAsync<ClientTaskHttpResponse[]>($"{filter}&page=3"))!);
        Assert.Empty((await browser.GetFromJsonAsync<ClientTaskHttpResponse[]>($"{url}/tasks?recommendationId={archived.Id.Value}"))!);

        urgent.MarkClientReplyAsRead(question.Id);
        await db.SaveChangesAsync();
        ClientProfileHttpResponse? refreshed = await browser.GetFromJsonAsync<ClientProfileHttpResponse>(url);
        Assert.NotNull(refreshed);
        Assert.Equal(latest.Id.Value, refreshed.LatestReply?.Id);
        Assert.False(refreshed.LatestReply?.HasUnreadReplies);
        Assert.Equal(seen.Text, refreshed.LatestReply?.LastClientReplyText);
    }

    [RequiresDockerFact]
    public Task ConcurrentCancellation_RejectsReopenAndRollsBackItsNotificationAsync() =>
        AssertStaleWriteRejectedAsync(cancel: true);

    [RequiresDockerFact]
    public Task ReopenedTask_RejectsStaleCompletionAndRollsBackItsNotificationEvenWithFrozenClockAsync() =>
        AssertStaleWriteRejectedAsync(cancel: false);

    private async Task AssertStaleWriteRejectedAsync(bool cancel) {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        await using FoodDiaryDbContext db = TransactionWait.CreateWriter(scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>());
        var owner = User.Create($"owner-{Guid.NewGuid():N}@example.com", "hash");
        var client = User.Create($"client-{Guid.NewGuid():N}@example.com", "hash");
        client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true,
            PrivacyNoticeVersions.Current, DateTime.UtcNow);
        var invitation = DietologistInvitation.Create(client.Id, owner.Email!, Guid.NewGuid().ToString("N"),
            DateTime.UtcNow.AddDays(1), DietologistPermissions.AllEnabled);
        invitation.Accept(owner.Id);
        // Start with a non-null timestamp, then exercise another round-trip within one clock tick.
        using IDisposable clock = DomainTime.Override(new FrozenClock(DateTimeOffset.UtcNow));
        var task = ClientTask.Create(owner.Id, client.Id, "Status race", details: null, dueAtUtc: null, invitationId: invitation.Id);
        task.Complete();
        if (!cancel) {
            task.Reopen();
        }
        db.AddRange(owner, client, invitation, task);
        await db.SaveChangesAsync();
        DateTime? observedAt = task.StatusChangedAtUtc;
        using HttpClient browser = factory.CreateClient();
        browser.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        browser.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, client.Id.Value.ToString());
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        CancellationToken token = timeout.Token;

        await using IDbContextTransaction edit = await db.Database.BeginTransactionAsync(token);
        if (cancel) {
            task.Reopen();
            await db.SaveChangesAsync(token);
            task.Cancel();
        } else {
            task.Complete();
            await db.SaveChangesAsync(token);
            task.Reopen();
        }
        await db.SaveChangesAsync(token);
        Task<HttpResponseMessage> staleWrite = browser.PutAsJsonAsync(
            $"/api/v1/client-tasks/{task.Id.Value}/status",
            new { status = cancel ? "Open" : "Completed", expectedStatusChangedAtUtc = observedAt }, token);
        bool blocked;
        try {
            blocked = await TransactionWait.ObserveAsync(db, staleWrite, token);
        } finally {
            await edit.CommitAsync(token);
        }

        using HttpResponseMessage result = await staleWrite;
        Assert.True(blocked, $"Expected a competing status write, got {result.StatusCode}.");
        Assert.Equal(HttpStatusCode.Conflict, result.StatusCode);
        ClientTask persisted = await db.ClientTasks.AsNoTracking().SingleAsync(t => t.Id == task.Id, token);
        Assert.Equal(task.Status, persisted.Status);
        Assert.Equal(task.StatusChangedAtUtc, persisted.StatusChangedAtUtc);
        Assert.True(persisted.StatusChangedAtUtc > observedAt);
        Assert.False(await db.Notifications.AnyAsync(n => n.UserId == owner.Id &&
            n.Type == NotificationTypes.ClientTaskChangedForDietologist, token));
    }

    [RequiresDockerTheory]
    [InlineData(true)]
    [InlineData(false)]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.Commands.ChangeClientTaskStatus.ChangeClientTaskStatusCommand")]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.Commands.CancelClientTask.CancelClientTaskCommand")]
    public async Task TaskMutations_RollBackStaleWritesAndRejectThePreviousInvitationAsync(bool cancel) {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        await using FoodDiaryDbContext db = TransactionWait.CreateWriter(scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>());
        var owner = User.Create($"owner-{Guid.NewGuid():N}@example.com", "hash");
        var client = User.Create($"client-{Guid.NewGuid():N}@example.com", "hash");
        client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        DateTime expiry = DateTime.UtcNow.AddDays(1);
        var first = DietologistInvitation.Create(client.Id, owner.Email!, Guid.NewGuid().ToString("N"), expiry, DietologistPermissions.AllEnabled);
        first.Accept(owner.Id);
        var task = ClientTask.Create(owner.Id, client.Id, "Earlier task", details: null, dueAtUtc: null, invitationId: first.Id);
        db.AddRange(owner, client, first, task);
        await db.SaveChangesAsync();
        UserId recipient = cancel ? client.Id : owner.Id;
        string notification = cancel ? NotificationTypes.ClientTaskCancelled : NotificationTypes.ClientTaskChangedForDietologist;
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        CancellationToken token = timeout.Token;

        // The worker reads Open and stages a notification before its optimistic write loses to this completion.
        await using (IDbContextTransaction edit = await db.Database.BeginTransactionAsync(token)) {
            task.Complete();
            await db.SaveChangesAsync(token);
            Task<Result> stale = DispatchAsync(task.Id.Value, "Completed", token);
            bool blocked;
            try {
                blocked = await TransactionWait.ObserveAsync(db, stale, token);
            } finally {
                await edit.CommitAsync(token);
            }
            Assert.True(blocked, "The competing task mutation must reach the uncommitted row.");
            if (cancel) {
                await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => stale);
            } else {
                // The serializable completion retries against the winner. Repeating the same
                // status and meal is a no-op, including the first attempt's notification.
                ResultAssert.Success(await stale);
                ClientTask winner = await db.ClientTasks.AsNoTracking().SingleAsync(row => row.Id == task.Id, token);
                Assert.Equal(ClientTaskStatus.Completed, winner.Status);
                Assert.Equal(task.StatusChangedAtUtc, winner.StatusChangedAtUtc);
            }
        }
        Assert.False(await db.Notifications.AnyAsync(n => n.UserId == recipient && n.Type == notification, token));

        first.Revoke();
        await db.SaveChangesAsync(token);
        var next = DietologistInvitation.Create(client.Id, owner.Email!, Guid.NewGuid().ToString("N"), expiry, DietologistPermissions.AllEnabled);
        next.Accept(owner.Id);
        var current = ClientTask.Create(owner.Id, client.Id, "New task", details: null, dueAtUtc: null, invitationId: next.Id);
        db.AddRange(next, current);
        await db.SaveChangesAsync(token);

        Result denied = await DispatchAsync(task.Id.Value, "Open", token);
        Assert.Equal(DietologistErrors.AccessDenied.Code, denied.Error.Code);
        ClientTask preserved = await db.ClientTasks.AsNoTracking().SingleAsync(row => row.Id == task.Id, token);
        Assert.Equal(ClientTaskStatus.Completed, preserved.Status);
        Assert.Equal(task.StatusChangedAtUtc, preserved.StatusChangedAtUtc);
        Assert.False(await db.Notifications.AnyAsync(n => n.UserId == recipient && n.Type == notification, token));

        Result accepted = await DispatchAsync(current.Id.Value, "Completed", token);
        Assert.True(accepted.IsSuccess);
        ClientTask changed = await db.ClientTasks.AsNoTracking().SingleAsync(row => row.Id == current.Id, token);
        Assert.Equal(cancel ? ClientTaskStatus.Cancelled : ClientTaskStatus.Completed, changed.Status);
        Assert.Equal(1, await db.Notifications.CountAsync(n => n.UserId == recipient && n.Type == notification, token));

        async Task<Result> DispatchAsync(Guid taskId, string status, CancellationToken cancellationToken) {
            await using AsyncServiceScope worker = factory.Services.CreateAsyncScope();
            ISender sender = worker.ServiceProvider.GetRequiredService<ISender>();
            return cancel
                ? await sender.Send(taskId.ToCancelClientTaskCommand(owner.Id.Value), cancellationToken)
                : await sender.Send(new ChangeClientTaskStatusHttpRequest(status).ToCommand(client.Id.Value, taskId), cancellationToken);
        }
    }

    [RequiresDockerTheory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ConcurrentStatusChanges_RejectStaleChangesAsync(bool cancel) {
        await using AsyncServiceScope first = factory.Services.CreateAsyncScope();
        await using AsyncServiceScope second = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext writer = first.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        FoodDiaryDbContext clientWriter = second.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var owner = User.Create($"owner-{Guid.NewGuid():N}@example.com", "hash");
        var client = User.Create($"client-{Guid.NewGuid():N}@example.com", "hash");
        var task = ClientTask.Create(owner.Id, client.Id, "Status race", details: null, dueAtUtc: null);
        if (cancel) {
            task.Complete();
        }
        writer.AddRange(owner, client, task);
        await writer.SaveChangesAsync();
        ClientTask stale = await clientWriter.ClientTasks.SingleAsync(row => row.Id == task.Id);
        if (cancel) {
            task.Reopen();
            task.Cancel();
            stale.Reopen();
        } else {
            task.Complete();
            stale.Complete();
        }

        await writer.SaveChangesAsync();
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => clientWriter.SaveChangesAsync());
        ClientTask stored = await writer.ClientTasks.AsNoTracking().SingleAsync(row => row.Id == task.Id);
        Assert.Equal(task.Status, stored.Status);
    }

    [RequiresDockerTheory]
    [InlineData("complete")]
    [InlineData("cancel")]
    [InlineData("revoke")]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Contracts.Commands.SendClientTaskReminders.SendClientTaskRemindersCommand")]
    public async Task ConcurrentReminders_RecheckClosedTasksAndCommitOpenTasksOnlyOnceAsync(string change) {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        await using FoodDiaryDbContext db = TransactionWait.CreateWriter(scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>());
        DateTime now = DateTime.UtcNow;
        var owner = User.Create($"owner-{Guid.NewGuid():N}@example.com", "hash");
        var client = User.Create($"client-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"other-{Guid.NewGuid():N}@example.com", "hash");
        foreach (User recipient in new[] { client, other }) {
            var invitation = DietologistInvitation.Create(recipient.Id, owner.Email!, Guid.NewGuid().ToString("N"),
                now.AddDays(1), DietologistPermissions.AllEnabled);
            invitation.Accept(owner.Id);
            db.DietologistInvitations.Add(invitation);
        }
        var closed = ClientTask.Create(owner.Id, client.Id, "Closing", details: null, now.AddHours(1),
            db.DietologistInvitations.Local.Single(row => row.ClientUserId == client.Id).Id);
        var open = ClientTask.Create(owner.Id, other.Id, "Open", details: null, now.AddHours(2),
            db.DietologistInvitations.Local.Single(row => row.ClientUserId == other.Id).Id);
        db.AddRange(owner, client, other, closed, open);
        await db.SaveChangesAsync();

        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        CancellationToken token = timeout.Token;
        await using IDbContextTransaction edit = await db.Database.BeginTransactionAsync(token);
        if (change is "revoke") {
            DietologistInvitation relationship = db.DietologistInvitations.Local.Single(row => row.ClientUserId == client.Id);
            relationship.Revoke();
        } else if (change is "cancel") {
            closed.Cancel();
        } else {
            closed.Complete();
        }
        await db.SaveChangesAsync(token);

        Task<int> first = DispatchAsync(token);
        Task<int> second = DispatchAsync(token);
        bool blocked = false;
        try {
            blocked = await TransactionWait.ObserveAsync(db, Task.WhenAny(first, second), token);
        } finally {
            await edit.CommitAsync(token);
        }

        int[] processed = await Task.WhenAll(first, second);
        Assert.True(blocked, "The reminder query must wait for the uncommitted status change.");
        Assert.Equal([0, 1], processed.Order());
        Assert.Equal(0, await DispatchAsync(token));
        Assert.Null((await db.ClientTasks.AsNoTracking().SingleAsync(task => task.Id == closed.Id, token)).DueReminderSentAtUtc);
        Assert.NotNull((await db.ClientTasks.AsNoTracking().SingleAsync(task => task.Id == open.Id, token)).DueReminderSentAtUtc);
        Assert.False(await db.Notifications.AnyAsync(n => n.UserId == client.Id && n.Type == NotificationTypes.ClientTaskDueSoon, token));
        Assert.Equal(1, await db.Notifications.CountAsync(n => n.UserId == other.Id && n.Type == NotificationTypes.ClientTaskDueSoon, token));

        async Task<int> DispatchAsync(CancellationToken cancellationToken) {
            await using AsyncServiceScope worker = factory.Services.CreateAsyncScope();
            return await worker.ServiceProvider.GetRequiredService<ISender>()
                .Send(new SendClientTaskRemindersCommand(now), cancellationToken);
        }
    }
}
