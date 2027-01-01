using System.Net;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Notifications.Presentation.Responses;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class NotificationReadStatusIntegrationTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    [RequiresDockerFact]
    public async Task Inbox_TaskUnreadFindsOlderNoticesForThisOwnerOnlyAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext context = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"task-notices-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"task-other-{Guid.NewGuid():N}@example.com", "hash");
        var taskId = Guid.NewGuid();
        var reminder = new ClientTaskReminderTarget(taskId, Guid.NewGuid(), DateTime.UtcNow.AddHours(2), StatusChangedAtUtc: null);
        var assigned = Notification.Create(user.Id, NotificationTypes.NewClientTask, "{}", taskId.ToString("D"));
        var due = Notification.Create(user.Id, NotificationTypes.ClientTaskDueSoon, "{}", reminder.ToReference());
        var read = Notification.Create(user.Id, NotificationTypes.ClientTaskDueSoon, "{}", reminder.ToReference());
        read.MarkAsRead();
        context.Users.AddRange(user, other);
        context.Notifications.AddRange(assigned, due, read,
            Notification.Create(other.Id, NotificationTypes.NewClientTask, "{}", taskId.ToString("D")),
            Notification.Create(user.Id, NotificationTypes.NewClientTask, "{}", Guid.NewGuid().ToString("D")));
        using (DomainTime.Override(new FixedTimeProvider(DateTimeOffset.UtcNow.AddMinutes(1)))) {
            for (int i = 0; i < 51; i++) {
                context.Notifications.Add(Notification.Create(user.Id, NotificationTypes.MealReminder, "{}"));
            }
        }
        await context.SaveChangesAsync();

        using HttpClient browser = CreateClient(user.Id.Value);
        string path = $"/api/v1/notifications/tasks/{taskId:D}/unread";
        Guid[] ids = (await browser.GetFromJsonAsync<Guid[]>(path))!;
        Assert.Equal(new[] { assigned.Id.Value, due.Id.Value }.Order(), ids.Order());
        using HttpResponseMessage marked = await browser.PutAsync($"/api/v1/notifications/{assigned.Id.Value:D}/read", content: null);
        Assert.Equal(HttpStatusCode.NoContent, marked.StatusCode);
        Assert.Equal(due.Id.Value, Assert.Single((await browser.GetFromJsonAsync<Guid[]>(path))!));
    }

    [RequiresDockerFact]
    public async Task Inbox_PagesTiedDatesAndFiltersBeforeLimitingWithoutChangingGlobalCountsAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext context = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"inbox-page-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        Notification old;
        using (DomainTime.Override(new FixedTimeProvider(DateTimeOffset.UtcNow.AddDays(-2)))) {
            old = Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}");
        }
        context.Notifications.Add(old);
        using (DomainTime.Override(new FixedTimeProvider(DateTimeOffset.UtcNow.AddDays(-1)))) {
            for (int i = 0; i < 53; i++) {
                var item = Notification.Create(user.Id, NotificationTypes.NewComment, "{}");
                item.MarkAsRead();
                context.Notifications.Add(item);
            }
        }
        context.Notifications.Add(Notification.Create(user.Id, NotificationTypes.PasswordSetupSuggested, "{}"));
        await context.SaveChangesAsync();

        using HttpClient browser = CreateClient(user.Id.Value);
        const string overview = "/api/v1/notifications/overview";
        NotificationOverviewHttpResponse first = (await browser.GetFromJsonAsync<NotificationOverviewHttpResponse>(overview))!;
        Assert.Equal(50, first.Items.Count);
        Assert.All(first.Items, item => Assert.True(item.IsRead));
        Assert.Equal(1, first.UnreadCount);
        Assert.Equal(1, first.UnreadByCategory["diary"]);
        Assert.NotNull(first.NextCursor);
        NotificationOverviewHttpResponse last = (await browser.GetFromJsonAsync<NotificationOverviewHttpResponse>(
            $"{overview}?cursor={first.NextCursor}"))!;
        Assert.Equal(4, last.Items.Count);
        Assert.Equal(old.Id.Value, last.Items[^1].Id);
        Assert.Null(last.NextCursor);
        Assert.Equal(54, first.Items.Concat(last.Items).Select(row => row.Id).Distinct().Count());
        NotificationOverviewHttpResponse unread = (await browser.GetFromJsonAsync<NotificationOverviewHttpResponse>(
            $"{overview}?unreadOnly=true&limit=1"))!;
        Assert.Equal(old.Id.Value, Assert.Single(unread.Items).Id);
        Assert.Null(unread.NextCursor);
        NotificationOverviewHttpResponse recipes = (await browser.GetFromJsonAsync<NotificationOverviewHttpResponse>(
            $"{overview}?category=recipes&unreadOnly=true"))!;
        Assert.Empty(recipes.Items);
        Assert.Equal(first.Version, recipes.Version);
        Assert.Equal(1, recipes.UnreadCount);
        Assert.Equal(0, recipes.UnreadByCategory["recipes"]);
    }

    [RequiresDockerFact]
    public async Task Inbox_BulkReadRejectsBackdatedArrivalsAndPreservesOtherCategoriesAndInvisibleRowsAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext context = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"inbox-guard-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"inbox-foreign-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.AddRange(user, other);
        var recipe = Notification.Create(user.Id, NotificationTypes.NewComment, "{}");
        var legacy = Notification.Create(user.Id, "legacy", "{}");
        var hidden = Notification.Create(user.Id, NotificationTypes.PasswordSetupSuggested, "{}");
        var foreign = Notification.Create(other.Id, NotificationTypes.NewComment, "{}");
        context.Notifications.AddRange(recipe, legacy, hidden, foreign);
        await context.SaveChangesAsync();
        using HttpClient browser = CreateClient(user.Id.Value);
        const string overview = "/api/v1/notifications/overview";
        const string bulk = "/api/v1/notifications/read-all";
        const string badge = "/api/v1/notifications/unread-count?badgeOnly=true";
        NotificationOverviewHttpResponse before = (await browser.GetFromJsonAsync<NotificationOverviewHttpResponse>(overview))!;
        NotificationOverviewHttpResponse scopedBefore = (await browser.GetFromJsonAsync<NotificationOverviewHttpResponse>(
            $"{overview}?category=recipes&unreadOnly=true"))!;
        UnreadCountHttpResponse initialBadge = (await browser.GetFromJsonAsync<UnreadCountHttpResponse>(badge))!;
        Assert.Equal(2, initialBadge.Count);
        Assert.StartsWith("badge.2.", initialBadge.Version, StringComparison.Ordinal);
        Assert.Equal(2, before.UnreadCount);
        Assert.Equal(1, before.UnreadByCategory["other"]);
        using (DomainTime.Override(new FixedTimeProvider(DateTimeOffset.UtcNow.AddDays(-5)))) {
            context.Notifications.Add(Notification.Create(user.Id, NotificationTypes.NewComment, "{}"));
        }
        await context.SaveChangesAsync();
        using HttpResponseMessage rejected = await browser.PutAsync($"{bulk}?snapshot={before.Snapshot}&category=recipes", content: null);
        Assert.Equal(HttpStatusCode.Conflict, rejected.StatusCode);
        using HttpResponseMessage rejectedScoped = await browser.PutAsync($"{bulk}?snapshot={scopedBefore.Snapshot}&category=recipes", content: null);
        Assert.Equal(HttpStatusCode.Conflict, rejectedScoped.StatusCode);
        NotificationOverviewHttpResponse current = (await browser.GetFromJsonAsync<NotificationOverviewHttpResponse>(overview))!;
        Assert.Equal(3, current.UnreadCount);
        Assert.NotEqual(before.Version, current.Version, StringComparer.Ordinal);
        using HttpResponseMessage marked = await browser.PutAsync($"{bulk}?snapshot={current.Snapshot}&category=recipes", content: null);
        Assert.Equal(HttpStatusCode.NoContent, marked.StatusCode);
        UnreadCountHttpResponse count = (await browser.GetFromJsonAsync<UnreadCountHttpResponse>("/api/v1/notifications/unread-count"))!;
        Assert.Equal(1, count.Count);
        Assert.NotEqual(current.Version, count.Version, StringComparer.Ordinal);
        NotificationOverviewHttpResponse otherCategory = (await browser.GetFromJsonAsync<NotificationOverviewHttpResponse>(
            $"{overview}?category=other"))!;
        Assert.Equal(legacy.Id.Value, Assert.Single(otherCategory.Items).Id);
        Assert.Equal(otherCategory.Version, count.Version);

        // The old section snapshot remains valid after an unrelated arrival, but cannot apply to another scope.
        var fresh = Notification.Create(user.Id, NotificationTypes.NewComment, "{}");
        context.Notifications.Add(fresh);
        await context.SaveChangesAsync();
        UnreadCountHttpResponse replaced = (await browser.GetFromJsonAsync<UnreadCountHttpResponse>(badge))!;
        Assert.Equal(initialBadge.Count, replaced.Count);
        Assert.NotEqual(initialBadge.Version, replaced.Version, StringComparer.Ordinal);
        using HttpResponseMessage crossScope = await browser.PutAsync($"{bulk}?snapshot={otherCategory.Snapshot}&category=recipes", content: null);
        Assert.Equal(HttpStatusCode.Conflict, crossScope.StatusCode);
        using HttpResponseMessage global = await browser.PutAsync($"{bulk}?snapshot={otherCategory.Snapshot}", content: null);
        Assert.Equal(HttpStatusCode.Conflict, global.StatusCode);
        using HttpResponseMessage remaining = await browser.PutAsync($"{bulk}?snapshot={otherCategory.Snapshot}&category=other", content: null);
        Assert.Equal(HttpStatusCode.NoContent, remaining.StatusCode);
        Assert.Equal(3, await context.Notifications.CountAsync(item => item.UserId == user.Id && item.IsRead));
        Assert.False(await context.Notifications.AnyAsync(item => item.IsRead && (item.Id == hidden.Id || item.Id == foreign.Id || item.Id == fresh.Id)));
        using HttpResponseMessage last = await browser.PutAsync($"{bulk}?snapshot={current.Snapshot}&category=recipes", content: null);
        Assert.Equal(HttpStatusCode.Conflict, last.StatusCode);
        using HttpResponseMessage lastRead = await browser.PutAsync($"/api/v1/notifications/{fresh.Id.Value}/read", content: null);
        Assert.Equal(HttpStatusCode.NoContent, lastRead.StatusCode);
        UnreadCountHttpResponse empty = (await browser.GetFromJsonAsync<UnreadCountHttpResponse>(badge))!;
        Assert.Equal(0, empty.Count);
        Assert.Equal("badge.0.0", empty.Version, StringComparer.Ordinal);
    }

    [RequiresDockerFact]
    public async Task ReadStatus_SynchronizesDevicesBeyondFeedLimitAndPreservesOwnershipAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext context = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"push-sync-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"push-sync-other-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.AddRange(user, other);
        Notification old;
        using (DomainTime.Override(new FixedTimeProvider(DateTimeOffset.UtcNow.AddDays(-1)))) {
            old = Notification.Create(user.Id, "info", "{}");
        }
        var unread = Notification.Create(user.Id, "info", "{}");
        var foreign = Notification.Create(other.Id, "info", "{}");
        foreign.MarkAsRead();
        context.Notifications.AddRange(old, unread, foreign);
        for (int index = 0; index < 60; index++) {
            context.Notifications.Add(Notification.Create(user.Id, "info", "{}"));
        }
        await context.SaveChangesAsync();

        using HttpClient desktop = CreateClient(user.Id.Value);
        using HttpClient phone = CreateClient(user.Id.Value);
        Guid[] ids = [old.Id.Value, unread.Id.Value, foreign.Id.Value, Guid.NewGuid()];
        using HttpResponseMessage initial = await phone.PostAsJsonAsync("/api/v1/notifications/read-status", new { notificationIds = ids });
        initial.EnsureSuccessStatusCode();
        Assert.Empty((await initial.Content.ReadFromJsonAsync<ReadStatusPayload>())!.ReadIds);

        using HttpResponseMessage read = await desktop.PutAsync($"/api/v1/notifications/{old.Id.Value}/read", content: null);
        Assert.Equal(HttpStatusCode.NoContent, read.StatusCode);
        using HttpResponseMessage synchronized = await phone.PostAsJsonAsync("/api/v1/notifications/read-status", new { notificationIds = ids });
        synchronized.EnsureSuccessStatusCode();
        Assert.Equal(old.Id.Value, Assert.Single((await synchronized.Content.ReadFromJsonAsync<ReadStatusPayload>())!.ReadIds));

        using HttpResponseMessage readAll = await desktop.PutAsync("/api/v1/notifications/read-all", content: null);
        Assert.Equal(HttpStatusCode.NoContent, readAll.StatusCode);
        using HttpResponseMessage all = await phone.PostAsJsonAsync("/api/v1/notifications/read-status", new { notificationIds = ids });
        all.EnsureSuccessStatusCode();
        Assert.Equal(new[] { old.Id.Value, unread.Id.Value }.Order(), (await all.Content.ReadFromJsonAsync<ReadStatusPayload>())!.ReadIds.Order());
    }

    private HttpClient CreateClient(Guid userId) {
        HttpClient client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, userId.ToString());
        return client;
    }

    [ExcludeFromCodeCoverage]
    private sealed record ReadStatusPayload(Guid[] ReadIds);

    [ExcludeFromCodeCoverage]
    private sealed class FixedTimeProvider(DateTimeOffset now) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => now;
    }
}
