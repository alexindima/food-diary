using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Notifications.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class PersistenceRepositoryCoverageIntegrationTests {
    [RequiresDockerFact]
    public async Task Notifications_ExcludeHiddenRowsBeforeLimitingAndCounting() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        UserId userId = await AddUserAsync(context);
        UserId otherUserId = await AddUserAsync(context);
        var repository = new NotificationRepository(context.Notifications, FixedTime);
        for (int i = 0; i < 51; i++) {
            await repository.AddAsync(Notification.Create(userId, "visible", "{}"));
        }

        await context.SaveChangesAsync();
        for (int i = 0; i < 50; i++) {
            await repository.AddAsync(Notification.Create(userId, "hidden", "{}"));
        }

        await repository.AddAsync(Notification.Create(otherUserId, "visible", "{}"));
        await context.SaveChangesAsync();

        IReadOnlyList<NotificationReadModel> visible = await repository.GetByUserReadModelsAsync(userId, "hidden");
        Assert.Equal(50, visible.Count);
        Assert.All(visible, item => Assert.Equal("visible", item.Type));
        Assert.Equal(visible.OrderByDescending(item => item.CreatedAtUtc).ThenByDescending(item => item.Id), visible);
        Assert.Equal(51, await repository.GetVisibleUnreadCountAsync(userId, "hidden"));
        Assert.Equal(101, await repository.GetVisibleUnreadCountAsync(userId, excludedType: null));
        Assert.Contains(await repository.GetByUserReadModelsAsync(userId, excludedType: null), item => string.Equals(item.Type, "hidden", StringComparison.Ordinal));
    }

    [RequiresDockerFact]
    public async Task Notifications_FilterUnreadCountsAndExpireReadAndUnreadMessages() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        UserId userId = await AddUserAsync(context);

        var repository = new NotificationRepository(context.Notifications, FixedTime);
        Notification transient = await repository.AddAsync(Notification.Create(userId, "transient", "{}", "one"));
        Notification standard = await repository.AddAsync(Notification.Create(userId, "standard", "{}", "two"));
        await repository.AddAsync(Notification.Create(userId, "standard", "{}", "three"));
        await context.SaveChangesAsync();

        Notification? tracked = await repository.GetByIdAsync(standard.Id, asTracking: true);
        Assert.NotNull(tracked);
        tracked.MarkAsRead();
        await repository.UpdateAsync(tracked);
        await context.SaveChangesAsync();

        Assert.NotNull(await repository.GetByIdAsync(standard.Id));
        Assert.True(await repository.ExistsAsync(userId, "standard", "two"));
        Assert.Equal(3, (await repository.GetByUserAsync(userId, limit: 10)).Count);
        Assert.Equal(2, await repository.GetVisibleUnreadCountAsync(userId, excludedType: null));
        Assert.Equal(1, await repository.GetVisibleUnreadCountAsync(userId, "standard"));

        int emptyDeleted = await repository.DeleteExpiredBatchAsync(
            ["transient"],
            DateTime.UtcNow.AddYears(-1),
            DateTime.UtcNow.AddYears(-1),
            DateTime.UtcNow.AddYears(-1),
            DateTime.UtcNow.AddYears(-1),
            batchSize: 0);
        transient.MarkAsRead();
        await repository.UpdateAsync(transient);
        await context.SaveChangesAsync();
        int deleted = await repository.DeleteExpiredBatchAsync(
            ["transient"],
            DateTime.UtcNow.AddDays(1),
            DateTime.UtcNow.AddDays(1),
            DateTime.UtcNow.AddDays(1),
            DateTime.UtcNow.AddDays(1),
            batchSize: 10);
        await context.SaveChangesAsync();

        Assert.Equal(0, emptyDeleted);
        Assert.Equal(3, deleted);
        Assert.Equal(0, await repository.GetVisibleUnreadCountAsync(userId, excludedType: null));
    }

    [RequiresDockerFact]
    public async Task MarkAllReadAsync_UpdatesOnlyUnreadNotificationsForTheRequestedUser() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        UserId userId = await AddUserAsync(context);
        UserId otherUserId = await AddUserAsync(context);
        var repository = new NotificationRepository(context.Notifications, FixedTime);
        DateTime earlier = FixedNow.AddDays(-1);
        using IDisposable creationTime = DomainTime.Override(new FixedDateTimeProvider(earlier));
        var first = Notification.Create(userId, "standard", "{}", "first");
        var second = Notification.Create(userId, "transient", "{}", "second");
        var alreadyRead = Notification.Create(userId, "standard", "{}", "read");
        alreadyRead.MarkAsRead();
        var other = Notification.Create(otherUserId, "standard", "{}", "other");
        context.Notifications.AddRange(first, second, alreadyRead, other);
        await context.SaveChangesAsync();

        await repository.MarkAllReadAsync(userId);
        context.ChangeTracker.Clear();

        var owned = (await repository.GetByUserAsync(userId)).ToDictionary(item => item.Id);
        Notification untouched = Assert.Single(await repository.GetByUserAsync(otherUserId));
        Assert.Equal(3, owned.Count);
        Assert.All([owned[first.Id], owned[second.Id]], updated => Assert.Multiple(
            () => Assert.True(updated.IsRead),
            () => Assert.Equal(FixedNow, updated.ReadAtUtc),
            () => Assert.Equal(FixedNow, updated.ModifiedOnUtc)));
        Assert.Multiple(
            () => Assert.True(owned[alreadyRead.Id].IsRead),
            () => Assert.Equal(earlier, owned[alreadyRead.Id].ReadAtUtc),
            () => Assert.Equal(earlier, owned[alreadyRead.Id].ModifiedOnUtc),
            () => Assert.Equal(other.Id, untouched.Id),
            () => Assert.False(untouched.IsRead),
            () => Assert.Null(untouched.ReadAtUtc),
            () => Assert.Null(untouched.ModifiedOnUtc));
    }

    [RequiresDockerFact]
    public async Task WebPushSubscriptions_RefreshByEndpointAndSupportBatchAndSingleDeletion() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        UserId userId = await AddUserAsync(context);

        var repository = new WebPushSubscriptionRepository(context.WebPushSubscriptions);
        await repository.DeleteRangeAsync([]);

        WebPushSubscription subscription = await repository.AddAsync(WebPushSubscription.Create(
            userId,
            $"https://push.example.com/{Guid.NewGuid():N}",
            "p256",
            "auth",
            DateTime.UtcNow.AddDays(1),
            locale: "en",
            userAgent: "tests"));
        await context.SaveChangesAsync();
        WebPushSubscription? tracked = await repository.GetByEndpointAsync(subscription.Endpoint, asTracking: true);
        Assert.NotNull(tracked);
        tracked.Refresh("p256-new", "auth-new", DateTime.UtcNow.AddDays(2), locale: "ru", userAgent: "tests/2");
        await repository.UpdateAsync(tracked);
        await context.SaveChangesAsync();

        WebPushSubscription? refreshed = await repository.GetByEndpointAsync(subscription.Endpoint);
        Assert.NotNull(refreshed);
        Assert.Multiple(
            () => Assert.Equal("p256-new", refreshed.P256Dh),
            () => Assert.Equal("auth-new", refreshed.Auth),
            () => Assert.Equal("ru", refreshed.Locale),
            () => Assert.Equal("tests/2", refreshed.UserAgent));
        Assert.Single(await repository.GetByUserAsync(userId));
        await repository.DeleteRangeAsync([tracked]);
        await context.SaveChangesAsync();

        WebPushSubscription second = await repository.AddAsync(WebPushSubscription.Create(
            userId,
            $"https://push.example.com/{Guid.NewGuid():N}",
            "p256",
            "auth"));
        await context.SaveChangesAsync();
        await repository.DeleteAsync(second);
        await context.SaveChangesAsync();

        Assert.Empty(await repository.GetByUserAsync(userId));
    }
}
