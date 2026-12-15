using System.Reflection;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Notifications.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Notifications.Infrastructure.Tests.Persistence;

[ExcludeFromCodeCoverage]
public sealed class NotificationRepositoryTests {
    [Fact]
    public async Task ReadStatus_ReturnsOnlyRequestedReadNotificationsOwnedByUserAsync() {
        await using FoodDiaryDbContext context = CreateContext();
        var user = User.Create("read-status@example.com", "hash");
        var other = User.Create("read-status-other@example.com", "hash");
        var read = Notification.Create(user.Id, "info", "{}");
        read.MarkAsRead();
        var unread = Notification.Create(user.Id, "info", "{}");
        var foreign = Notification.Create(other.Id, "info", "{}");
        foreign.MarkAsRead();
        var unrequested = Notification.Create(user.Id, "info", "{}");
        unrequested.MarkAsRead();
        context.Notifications.AddRange(read, unread, foreign, unrequested);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var repository = new NotificationReadStatusRepository(context.Notifications);

        IReadOnlyList<Guid> ids = await repository.GetReadIdsAsync(user.Id, [read.Id, unread.Id, foreign.Id], CancellationToken.None);

        Assert.Equal(read.Id.Value, Assert.Single(ids));
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [Theory]
    [InlineData("standard", true, 100, 1, false)]
    [InlineData("standard", true, 1, 61, true)]
    [InlineData("standard", true, 61, null, true)]
    [InlineData("standard", true, 91, 60, false)]
    [InlineData("standard", false, 90, null, false)]
    [InlineData("standard", false, 91, null, true)]
    [InlineData("transient", true, 30, 3, false)]
    [InlineData("transient", true, 30, 4, true)]
    [InlineData("transient", false, 7, null, false)]
    [InlineData("transient", false, 8, null, true)]
    public void ExpirationPredicate_UsesTheCurrentReadStatusAndStrictCutoff(
        string type, bool isRead, int createdDaysAgo, int? readDaysAgo, bool expected) {
        var now = new DateTime(2026, 5, 21, 0, 0, 0, DateTimeKind.Utc);
        var user = User.Create("retention@example.com", "hash");
        var notification = Notification.Create(user.Id, type, NotificationPayloads.Empty());
        SetAuditState(notification, now.AddDays(-createdDaysAgo), isRead,
            readDaysAgo is { } days ? now.AddDays(-days) : null);

        Func<Notification, bool> expired = NotificationRepository.ExpirationPredicate(
            ["transient", "transient", " "], now.AddDays(-3), now.AddDays(-7), now.AddDays(-60), now.AddDays(-90)).Compile();

        Assert.Equal(expected, expired(notification));
    }

    private static FoodDiaryDbContext CreateContext() {
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N"))
            .Options;

        return new FoodDiaryDbContext(options);
    }

    private static void SetAuditState(
        Notification notification,
        DateTime createdOnUtc,
        bool isRead,
        DateTime? readAtUtc) {
        SetProperty(notification, nameof(Notification.CreatedOnUtc), createdOnUtc);
        SetProperty(notification, nameof(Notification.IsRead), isRead);
        SetProperty(notification, nameof(Notification.ReadAtUtc), readAtUtc);
    }

    private static void SetProperty(Notification notification, string propertyName, object? value) {
        PropertyInfo property = FindProperty(typeof(Notification), propertyName);
        MethodInfo setter = property.GetSetMethod(nonPublic: true)
            ?? throw new InvalidOperationException($"Property '{propertyName}' does not have a setter.");

        setter.Invoke(notification, [value]);
    }

    private static PropertyInfo FindProperty(Type type, string propertyName) {
        for (Type? current = type; current is not null; current = current.BaseType) {
            PropertyInfo? property = current.GetProperty(
                propertyName,
                BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly);
            if (property is not null) {
                return property;
            }
        }

        throw new InvalidOperationException($"Property '{propertyName}' was not found.");
    }
}
