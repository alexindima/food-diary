using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Admin.Infrastructure.IntegrationTests.Integration;

public sealed partial class AdminUserPageIntegrationTests {
    [RequiresDockerFact]
    public async Task FilteredPages_SortAllMatchesBeforePagingAndPutMissingValuesLast() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var alex = User.Create("alex-sort@example.test", "hash");
        var zoe = User.Create("zoe-sort@example.test", "hash");
        var telegram = User.CreateTelegram(123_456, "hash");
        var inactive = User.Create("first-but-inactive@example.test", "hash");
        inactive.Deactivate();
        context.Users.AddRange(zoe, alex, telegram, inactive);

        var date = new DateTime(2026, 8, 1, 0, 0, 0, DateTimeKind.Utc);
        context.Entry(alex).Property(user => user.CreatedOnUtc).CurrentValue = date.AddDays(1);
        context.Entry(zoe).Property(user => user.CreatedOnUtc).CurrentValue = date;
        context.Entry(telegram).Property(user => user.CreatedOnUtc).CurrentValue = date.AddDays(2);
        context.Entry(inactive).Property(user => user.CreatedOnUtc).CurrentValue = date.AddDays(3);
        alex.RecordAuthenticationActivity(date.AddDays(6));
        zoe.RecordAuthenticationActivity(date.AddDays(5));
        context.Set<UserActivity>().AddRange(
            UserActivity.Create(alex.Id, date.AddDays(3)),
            UserActivity.Create(zoe.Id, date.AddDays(4)));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        await using ServiceProvider provider = CreateProvider(context);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IAdminUserPageReader reader = scope.ServiceProvider.GetRequiredService<IAdminUserPageReader>();
        var cases = new (UserAdministrationSort Sort, User[] Order)[] {
            (UserAdministrationSort.EmailAscending, [alex, zoe, telegram]),
            (UserAdministrationSort.EmailDescending, [zoe, alex, telegram]),
            (UserAdministrationSort.RegisteredAscending, [zoe, alex, telegram]),
            (UserAdministrationSort.RegisteredDescending, [telegram, alex, zoe]),
            (UserAdministrationSort.LastLoginAscending, [zoe, alex, telegram]),
            (UserAdministrationSort.LastLoginDescending, [alex, zoe, telegram]),
            (UserAdministrationSort.LastActiveAscending, [alex, zoe, telegram]),
            (UserAdministrationSort.LastActiveDescending, [zoe, alex, telegram]),
        };
        foreach ((UserAdministrationSort sort, User[] order) in cases) {
            for (int index = 0; index < order.Length; index++) {
                (IReadOnlyList<UserAdminReadModel> items, int total) = await ReadPageAsync(reader,
                    search: null, page: index + 1, limit: 1, UserAccountStatusFilter.Active,
                    new UserAdministrationFilter(Sort: sort), CancellationToken.None);
                Assert.Equal(order.Length, total);
                Assert.Equal(order[index].Id.Value, Assert.Single(items).Id);
            }
        }
        Assert.Empty(scope.ServiceProvider.GetRequiredService<SharedPersistenceDbContext>().ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task FilteredPage_UsesInclusiveLastLoginBoundsAndExcludesAccountsWithoutLogin() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var start = new DateTime(2030, 1, 2, 0, 0, 0, DateTimeKind.Utc);
        DateTime end = start.AddDays(1).AddTicks(-10);
        var before = User.Create("before-login@example.com", "hash");
        var first = User.Create("start-login@example.com", "hash");
        var last = User.Create("end-login@example.com", "hash");
        var after = User.Create("after-login@example.com", "hash");
        var never = User.Create("no-login@example.com", "hash");
        before.RecordAuthenticationActivity(start.AddTicks(-10));
        first.RecordAuthenticationActivity(start);
        last.RecordAuthenticationActivity(end);
        after.RecordAuthenticationActivity(end.AddTicks(10));
        context.Users.AddRange(before, first, last, after, never);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        await using ServiceProvider provider = CreateProvider(context);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IAdminUserPageReader reader = scope.ServiceProvider.GetRequiredService<IAdminUserPageReader>();
        var day = DateOnly.FromDateTime(start);

        (IReadOnlyList<UserAdminReadModel> bounded, int total) = await ReadPageAsync(reader,
            search: null, 1, 10, UserAccountStatusFilter.All,
            new UserAdministrationFilter(LastLoginFrom: day, LastLoginTo: day), CancellationToken.None);
        (IReadOnlyList<UserAdminReadModel> lowerBounded, _) = await ReadPageAsync(reader,
            search: null, 1, 10, UserAccountStatusFilter.All,
            new UserAdministrationFilter(LastLoginFrom: day), CancellationToken.None);
        (IReadOnlyList<UserAdminReadModel> upperBounded, _) = await ReadPageAsync(reader,
            search: null, 1, 10, UserAccountStatusFilter.All,
            new UserAdministrationFilter(LastLoginTo: day), CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(2, total),
            () => Assert.Equal(new[] { first.Id.Value, last.Id.Value }.Order(), bounded.Select(item => item.Id).Order()),
            () => Assert.Equal(3, lowerBounded.Count),
            () => Assert.Contains(lowerBounded, item => item.Id == after.Id.Value),
            () => Assert.Equal(3, upperBounded.Count),
            () => Assert.Contains(upperBounded, item => item.Id == before.Id.Value),
            () => Assert.Empty(scope.ServiceProvider.GetRequiredService<SharedPersistenceDbContext>().ChangeTracker.Entries()));
    }

    [RequiresDockerFact]
    public async Task FilteredPage_RestrictsLastActivityToInclusiveUtcCalendarDates() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var inside = User.Create("login-inside@example.com", "hash");
        var outside = User.Create("login-outside@example.com", "hash");
        var unknown = User.Create("unknown-activity@example.com", "hash");
        context.Users.AddRange(inside, outside, unknown);
        var date = new DateTime(2030, 1, 2, 0, 0, 0, DateTimeKind.Utc);
        unknown.RecordAuthenticationActivity(date);
        context.Set<UserActivity>().AddRange(
            UserActivity.Create(inside.Id, date.AddDays(1).AddTicks(-10)),
            UserActivity.Create(outside.Id, date.AddDays(1)));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        await using ServiceProvider provider = CreateProvider(context);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IAdminUserPageReader reader = scope.ServiceProvider.GetRequiredService<IAdminUserPageReader>();
        var filter = new UserAdministrationFilter(LastActiveFrom: new DateOnly(2030, 1, 2), LastActiveTo: new DateOnly(2030, 1, 2));
        (IReadOnlyList<UserAdminReadModel> items, int total) = await ReadPageAsync(reader, search: null, 1, 10, UserAccountStatusFilter.All, filter, CancellationToken.None);
        Assert.Equal(inside.Id.Value, Assert.Single(items).Id);
        Assert.Equal(1, total);
        Assert.Equal(date.AddDays(1).AddTicks(-10), items[0].LastActiveAtUtc);
        Assert.Empty(scope.ServiceProvider.GetRequiredService<SharedPersistenceDbContext>().ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task FilteredPage_CombinesRegistrationConfirmationAndRoleBeforePaging() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var first = User.Create("first-period@example.com", "hash");
        var second = User.Create("second-period@example.com", "hash");
        var outside = User.Create("outside-period@example.com", "hash");
        Role premium = await context.Roles.SingleAsync(role => role.Name == RoleNames.Premium);
        first.ReplaceRoles([premium]);
        second.ReplaceRoles([premium]);
        outside.ReplaceRoles([premium]);
        context.Users.AddRange(first, second, outside);
        var start = new DateTime(2026, 8, 1, 0, 0, 0, DateTimeKind.Utc);
        context.Entry(first).Property(user => user.CreatedOnUtc).CurrentValue = start;
        context.Entry(second).Property(user => user.CreatedOnUtc).CurrentValue = start.AddHours(1);
        context.Entry(outside).Property(user => user.CreatedOnUtc).CurrentValue = start.AddDays(1);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        await using ServiceProvider provider = CreateProvider(context);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IAdminUserPageReader reader = scope.ServiceProvider.GetRequiredService<IAdminUserPageReader>();
        var filter = new UserAdministrationFilter(new DateOnly(2026, 8, 1), new DateOnly(2026, 8, 1), RoleNames.Premium, EmailConfirmed: false);
        (IReadOnlyList<UserAdminReadModel> items, int total) = await ReadPageAsync(reader, search: null, page: 2, limit: 1, UserAccountStatusFilter.Active, filter, CancellationToken.None);
        Assert.Equal(2, total);
        Assert.Equal(first.Id.Value, Assert.Single(items).Id);
        Assert.Empty(scope.ServiceProvider.GetRequiredService<SharedPersistenceDbContext>().ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task Page_PreservesStatusOrderingPagingAndDetachedRoles() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var oldest = User.Create("oldest@example.com", "hash");
        var inactive = User.Create("inactive@example.com", "hash");
        var newest = User.Create("newest@example.com", "hash");
        var deleted = User.Create("deleted@example.com", "hash");
        inactive.Deactivate();
        deleted.MarkDeleted(DateTime.UtcNow);
        User[] ordered = [oldest, inactive, newest, deleted];
        context.Users.AddRange(ordered);
        DateTime start = new(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        for (int index = 0; index < ordered.Length; index++) {
            context.Entry(ordered[index]).Property(user => user.CreatedOnUtc).CurrentValue = start.AddDays(index);
        }

        Role premium = await context.Roles.SingleAsync(role => role.Name == RoleNames.Premium);
        context.UserRoles.Add(new UserRole(newest.Id, premium.Id));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        await using ServiceProvider provider = CreateProvider(context);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IAdminUserPageReader reader = scope.ServiceProvider.GetRequiredService<IAdminUserPageReader>();

        (IReadOnlyList<UserAdminReadModel> first, int total) = await ReadPageAsync(reader, search: null, page: 1, limit: 1, UserAccountStatusFilter.Active);
        UserAdminReadModel firstItem = Assert.Single(first);
        Assert.Multiple(
            () => Assert.Equal(2, total),
            () => Assert.Equal(newest.Id.Value, firstItem.Id),
            () => Assert.Equal([RoleNames.Premium], firstItem.Roles));
        Assert.Equal(oldest.Id.Value, Assert.Single((await ReadPageAsync(reader, search: null, page: 2, limit: 1, UserAccountStatusFilter.Active)).Items).Id);
        Assert.Equal(inactive.Id.Value, Assert.Single((await ReadPageAsync(reader, search: null, page: 1, limit: 10, UserAccountStatusFilter.Inactive)).Items).Id);
        Assert.Equal(deleted.Id.Value, Assert.Single((await ReadPageAsync(reader, search: null, page: 1, limit: 10, UserAccountStatusFilter.Deleted)).Items).Id);
        Assert.Equal(new[] { deleted.Id.Value, newest.Id.Value, inactive.Id.Value, oldest.Id.Value },
            (await ReadPageAsync(reader, search: null, page: 1, limit: 10, UserAccountStatusFilter.All)).Items.Select(user => user.Id));
        Assert.Equal(4, (await ReadPageAsync(reader, search: null, page: 1, limit: 10, (UserAccountStatusFilter)999)).TotalItems);
        Assert.Empty((await ReadPageAsync(reader, "missing", 1, 10, UserAccountStatusFilter.Active)).Items);
        Assert.Empty((await ReadPageAsync(reader, "%", 1, 10, UserAccountStatusFilter.Active)).Items);
        (IReadOnlyList<UserAdminReadModel> beyondEnd, int beyondTotal) = await ReadPageAsync(reader, search: null, page: 20, limit: 10, UserAccountStatusFilter.All);
        Assert.Multiple(
            () => Assert.Empty(beyondEnd),
            () => Assert.Equal(4, beyondTotal),
            () => Assert.Empty(scope.ServiceProvider.GetRequiredService<SharedPersistenceDbContext>().ChangeTracker.Entries()));
    }

    [RequiresDockerFact]
    public async Task Page_EscapesPercentUnderscoreAndBackslashInProfileSearch() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var literal = User.Create("100%real@example.com", "hash");
        literal.UpdatePersonalInfo(firstName: @"Mix_%\Value");
        var wildcardLookalike = User.Create("1000real@example.com", "hash");
        wildcardLookalike.UpdatePersonalInfo(firstName: "MixXXValue");
        context.Users.AddRange(literal, wildcardLookalike);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        await using ServiceProvider provider = CreateProvider(context);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IAdminUserPageReader reader = scope.ServiceProvider.GetRequiredService<IAdminUserPageReader>();

        foreach (string term in new[] { "_", "%", "100%real", @"\", @"  mix_%\value  " }) {
            (IReadOnlyList<UserAdminReadModel> items, int total) = await ReadPageAsync(reader, search: term, page: 1, limit: 10, UserAccountStatusFilter.All);
            Assert.Equal(literal.Id.Value, Assert.Single(items).Id);
            Assert.Equal(1, total);
        }

        Assert.Empty(scope.ServiceProvider.GetRequiredService<SharedPersistenceDbContext>().ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task Page_SystemOwnerIsExcludedEvenFromAllAccountsAndCancellationPropagates() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        context.Users.Add(User.CreateSystemContentOwner());
        await context.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(context);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IAdminUserPageReader reader = scope.ServiceProvider.GetRequiredService<IAdminUserPageReader>();
        var request = new AdminUserPageRequest(Search: null, Page: 1, Limit: 1, UserAccountStatusFilter.All,
            new UserAdministrationFilter(), Now, Feedback: null, ExpiredTrialWithoutSubscriptionOnly: false);
        AdminUserPage empty = await reader.GetPageAsync(request, CancellationToken.None);
        Assert.Empty(empty.Items);
        Assert.Equal(0, empty.TotalItems);
        using var cancellation = new CancellationTokenSource();
        await cancellation.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => reader.GetPageAsync(request, cancellation.Token));
    }

    private static async Task<(IReadOnlyList<UserAdminReadModel> Items, int TotalItems)> ReadPageAsync(
        IAdminUserPageReader reader,
        string? search,
        int page,
        int limit,
        UserAccountStatusFilter status,
        UserAdministrationFilter? filter = null,
        CancellationToken cancellationToken = default) {
        AdminUserPage result = await reader.GetPageAsync(new AdminUserPageRequest(
            search, page, limit, status, filter ?? new UserAdministrationFilter(), Now,
            Feedback: null, ExpiredTrialWithoutSubscriptionOnly: false), cancellationToken);
        return (result.Items, result.TotalItems);
    }
}
