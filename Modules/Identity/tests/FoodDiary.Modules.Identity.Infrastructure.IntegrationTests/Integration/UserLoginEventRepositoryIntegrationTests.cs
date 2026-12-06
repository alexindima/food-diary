using Microsoft.EntityFrameworkCore.Storage;
using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Modules.Identity.Domain.Entities.Users;
using FoodDiary.Modules.Identity.Infrastructure.Persistence.Users;
using FoodDiary.ReadModel.Composition.Identity;
using FoodDiary.Modules.Identity.Contracts.Authentication.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Identity.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class UserLoginEventRepositoryIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task GetPagedAsync_AppliesPeriodAndDeviceBeforeCountingAndPaging() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("period@example.com", "hash");
        var start = new DateTime(2030, 3, 28, 0, 0, 0, DateTimeKind.Utc);
        UserLoginEvent first = CreateLoginEvent(user, start, "Safari", "iOS", "Mobile");
        UserLoginEvent second = CreateLoginEvent(user, start.AddHours(1), "Safari", "iOS", "Mobile");
        context.Users.Add(user);
        context.UserLoginEvents.AddRange(first, second,
            CreateLoginEvent(user, start.AddSeconds(-1), "Safari", "iOS", "Mobile"),
            CreateLoginEvent(user, start.AddDays(1), "Safari", "iOS", "Mobile"),
            CreateLoginEvent(user, start.AddHours(2), "Chrome", "Linux", "Desktop"));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var repository = new UserLoginEventRepository(context.UserLoginEvents, new UserLoginEventQuery(context));
        (IReadOnlyList<UserLoginEventReadModel> items, int total) = await repository.GetPagedAsync(
            page: 2, limit: 1, user.Id.Value, search: null, CancellationToken.None, new DateTimeOffset(start), new DateTimeOffset(start.AddDays(1)), "password", "Mobile");
        Assert.Equal(2, total);
        Assert.Equal(first.Id, Assert.Single(items).Id);
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task GetPagedAsync_OrdersFilteredLoginEventsBeforePaging() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var start = new DateTime(2041, 3, 28, 0, 0, 0, DateTimeKind.Utc);
        var alpha = User.Create("login-sort-alpha@example.com", "hash");
        var zulu = User.Create("login-sort-zulu@example.com", "hash");
        var telegram = User.CreateTelegram(982_761, "hash");
        UserLoginEvent first = CreateSortableEvent(zulu, start, "password", "Mobile");
        UserLoginEvent second = CreateSortableEvent(telegram, start.AddHours(1), "telegram", device: null);
        UserLoginEvent third = CreateSortableEvent(alpha, start.AddHours(2), "google", "Desktop");
        context.Users.AddRange(alpha, zulu, telegram);
        context.UserLoginEvents.AddRange(first, second, third, CreateSortableEvent(alpha, start.AddDays(1), "google", "Tablet"));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var query = new UserLoginEventQuery(context);
        (UserLoginEventSort Sort, Guid[] Expected)[] cases = [
            (UserLoginEventSort.LoggedInDescending, [third.Id, second.Id, first.Id]),
            (UserLoginEventSort.LoggedInAscending, [first.Id, second.Id, third.Id]),
            (UserLoginEventSort.EmailAscending, [third.Id, first.Id, second.Id]),
            (UserLoginEventSort.EmailDescending, [first.Id, third.Id, second.Id]),
            (UserLoginEventSort.ProviderAscending, [third.Id, first.Id, second.Id]),
            (UserLoginEventSort.ProviderDescending, [second.Id, first.Id, third.Id]),
            (UserLoginEventSort.DeviceAscending, [third.Id, first.Id, second.Id]),
            (UserLoginEventSort.DeviceDescending, [first.Id, third.Id, second.Id]),
        ];
        foreach ((UserLoginEventSort sort, Guid[] expected) in cases) {
            for (int index = 0; index < expected.Length; index++) {
                (IReadOnlyList<UserLoginEventReadModel> items, int total) = await query.GetPagedAsync(
                    index + 1, 1, userId: null, search: null,
                    fromUtc: new DateTimeOffset(start), toUtc: new DateTimeOffset(start.AddDays(1)), sort: sort);
                Assert.Equal(expected.Length, total);
                Assert.Equal(expected[index], Assert.Single(items).Id);
            }
        }
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task DeleteOlderThanAsync_DeletesOnlyExpiredEventsWithinBatch() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"login-delete-{Guid.NewGuid():N}@example.com", "hash");
        var cutoffUtc = new DateTime(2030, 3, 28, 12, 0, 0, DateTimeKind.Utc);
        UserLoginEvent oldest = CreateLoginEvent(user, cutoffUtc.AddDays(-3), "Chrome", "Windows", "Desktop");
        UserLoginEvent older = CreateLoginEvent(user, cutoffUtc.AddDays(-2), "Firefox", "Linux", "Desktop");
        UserLoginEvent fresh = CreateLoginEvent(user, cutoffUtc.AddMinutes(1), "Safari", "iOS", "Mobile");
        context.Users.Add(user);
        context.UserLoginEvents.AddRange(oldest, older, fresh);
        await context.SaveChangesAsync();

        var repository = new UserLoginEventRepository(context.UserLoginEvents, new UserLoginEventQuery(context));

        int firstDeletedCount = await repository.DeleteOlderThanAsync(cutoffUtc, batchSize: 1);
        int secondDeletedCount = await repository.DeleteOlderThanAsync(cutoffUtc, batchSize: 10);

        Assert.Equal(1, firstDeletedCount);
        Assert.Equal(1, secondDeletedCount);
        UserLoginEvent remaining = await context.UserLoginEvents.AsNoTracking().SingleAsync();
        Assert.Equal(fresh.Id, remaining.Id);
    }

    [RequiresDockerFact]
    public async Task GetPagedAsync_FiltersSearchAndReturnsUserMetadata() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var matchingUser = User.Create($"login-search-{Guid.NewGuid():N}@example.com", "hash");
        var otherUser = User.Create($"login-other-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.AddRange(matchingUser, otherUser);
        context.UserLoginEvents.AddRange(
            CreateLoginEvent(matchingUser, new DateTime(2030, 3, 28, 12, 0, 0, DateTimeKind.Utc), "Chrome", "Windows", "Desktop"),
            CreateLoginEvent(otherUser, new DateTime(2030, 3, 28, 13, 0, 0, DateTimeKind.Utc), "Safari", "iOS", "Mobile"));
        await context.SaveChangesAsync();

        var repository = new UserLoginEventRepository(context.UserLoginEvents, new UserLoginEventQuery(context));

        (IReadOnlyList<UserLoginEventReadModel>? items, int totalItems) = await repository.GetPagedAsync(
            page: 1,
            limit: 10,
            userId: null,
            search: "windows");

        UserLoginEventReadModel item = Assert.Single(items);
        Assert.Equal(1, totalItems);
        Assert.Equal(matchingUser.Id.Value, item.UserId);
        Assert.Equal(matchingUser.Email, item.UserEmail);
        Assert.Equal("Windows", item.OperatingSystem);
        Assert.Equal("Chrome", item.BrowserName);
    }

    [RequiresDockerFact]
    public async Task GetDeviceSummaryAsync_AggregatesWithinDateRange() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"login-summary-{Guid.NewGuid():N}@example.com", "hash");
        var fromUtc = new DateTime(2030, 3, 1, 0, 0, 0, DateTimeKind.Utc);
        var toUtc = new DateTime(2030, 3, 31, 23, 59, 59, DateTimeKind.Utc);
        var latestDesktopAtUtc = new DateTime(2030, 3, 20, 12, 0, 0, DateTimeKind.Utc);
        context.Users.Add(user);
        context.UserLoginEvents.AddRange(
            CreateLoginEvent(user, new DateTime(2030, 2, 28, 12, 0, 0, DateTimeKind.Utc), "Chrome", "Windows", "Desktop"),
            CreateLoginEvent(user, new DateTime(2030, 3, 10, 12, 0, 0, DateTimeKind.Utc), "Chrome", "Windows", "Desktop"),
            CreateLoginEvent(user, latestDesktopAtUtc, "Chrome", "Windows", "Desktop"),
            CreateLoginEvent(user, new DateTime(2030, 3, 15, 12, 0, 0, DateTimeKind.Utc), "Safari", "iOS", "Mobile"));
        await context.SaveChangesAsync();

        var repository = new UserLoginEventRepository(context.UserLoginEvents, new UserLoginEventQuery(context));

        IReadOnlyList<UserLoginDeviceSummaryModel> summary = await repository.GetDeviceSummaryAsync(fromUtc, toUtc);

        UserLoginDeviceSummaryModel desktop = Assert.Single(summary, item => string.Equals(item.Key, "device:Desktop", StringComparison.Ordinal));
        Assert.Equal(2, desktop.Count);
        Assert.Equal(latestDesktopAtUtc, desktop.LastSeenAtUtc);
        Assert.Contains(summary, item => string.Equals(item.Key, "browser:Chrome", StringComparison.Ordinal) && item.Count == 2);
        Assert.Contains(summary, item => string.Equals(item.Key, "os:iOS", StringComparison.Ordinal) && item.Count == 1);
        Assert.DoesNotContain(summary, item => item.LastSeenAtUtc < fromUtc || item.LastSeenAtUtc > toUtc);
    }

    [RequiresDockerFact]
    public async Task ComposedQuery_PreservesLiteralSearchAndUncommittedVisibilityAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("literal-login@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var query = new UserLoginEventQuery(context);
        await using (IDbContextTransaction transaction = await context.Database.BeginTransactionAsync()) {
            var repository = new UserLoginEventRepository(context.UserLoginEvents, query);
            await repository.AddAsync(CreateLoginEvent(user, DateTime.UtcNow, @"Literal%_\", "Linux", "Desktop"));
            await repository.AddAsync(CreateLoginEvent(user, DateTime.UtcNow, "LiteralXYZ", "Linux", "Desktop"));
            await context.SaveChangesAsync();
            context.ChangeTracker.Clear();
            (IReadOnlyList<UserLoginEventReadModel> items, int total) = await repository.GetPagedAsync(
                page: 1, limit: 10, user.Id.Value, search: @"%_\");
            Assert.Equal(1, total);
            Assert.Equal(user.Email, Assert.Single(items).UserEmail);
            Assert.Empty(context.ChangeTracker.Entries());
            await transaction.RollbackAsync();
        }
        Assert.Empty((await query.GetPagedAsync(page: 1, limit: 10, user.Id.Value, search: null)).Items);
    }

    private static UserLoginEvent CreateSortableEvent(User user, DateTime utc, string provider, string? device) =>
        UserLoginEvent.Create(user.Id, provider, ipAddress: null, userAgent: null, browserName: null, browserVersion: null,
            operatingSystem: null, device, utc);

    private static UserLoginEvent CreateLoginEvent(
        User user,
        DateTime loggedInAtUtc,
        string browserName,
        string operatingSystem,
        string deviceType) =>
        UserLoginEvent.Create(
            user.Id,
            "password",
            "203.0.113.42",
            $"Mozilla/5.0 {browserName}",
            browserName,
            "125.0",
            operatingSystem,
            deviceType,
            loggedInAtUtc);
}
