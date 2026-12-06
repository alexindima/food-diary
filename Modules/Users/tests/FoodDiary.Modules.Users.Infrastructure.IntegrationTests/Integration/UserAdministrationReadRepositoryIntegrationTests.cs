using FoodDiary.Modules.Users.Domain.ValueObjects;
using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Infrastructure.Persistence.Users;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Users.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class UserAdministrationReadRepositoryIntegrationTests(PostgresDatabaseFixture databaseFixture) {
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

        var repository = new UserAdministrationReadRepository(context.Users, context.UserRoles);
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
                (IReadOnlyList<UserAdminReadModel> items, int total) = await repository.GetFilteredPagedReadModelsAsync(
                    search: null, page: index + 1, limit: 1, UserAccountStatusFilter.Active,
                    new UserAdministrationFilter(Sort: sort), CancellationToken.None);
                Assert.Equal(order.Length, total);
                Assert.Equal(order[index].Id.Value, Assert.Single(items).Id);
            }
        }
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task AdministrationStateSynchronizesReadsAndRequiresAnExistingAccountSelector() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var active = User.Create("administration-state@example.test", "hash");
        var deleted = User.Create("deleted-administration-state@example.test", "hash");
        deleted.MarkDeleted(DateTime.UtcNow);
        context.Users.AddRange(active, deleted);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        using var cancellation = new CancellationTokenSource();
        var synchronizationTokens = new List<CancellationToken>();
        var reader = new UserAdministrationReadRepository(context.Users, context.UserRoles, token => {
            synchronizationTokens.Add(token);
            return Task.CompletedTask;
        });

        UserAdministrationStateModel? unspecified = await reader.GetAdministrationStateAsync(id: null, "  ", cancellation.Token);
        UserAdministrationStateModel? removed = await reader.GetAdministrationStateAsync(deleted.Id, email: null, cancellation.Token);
        UserAdministrationStateModel? found = await reader.GetAdministrationStateAsync(id: null, " ADMINISTRATION-STATE@example.test ", cancellation.Token);

        Assert.Multiple(
            () => Assert.Null(unspecified),
            () => Assert.Null(removed),
            () => Assert.Equal(active.Id, found?.UserId),
            () => Assert.Equal([cancellation.Token, cancellation.Token, cancellation.Token], synchronizationTokens),
            () => Assert.Empty(context.ChangeTracker.Entries()));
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
        var repository = new UserAdministrationReadRepository(context.Users, context.UserRoles);
        var day = DateOnly.FromDateTime(start);

        (IReadOnlyList<UserAdminReadModel> bounded, int total) = await repository.GetFilteredPagedReadModelsAsync(
            search: null, 1, 10, UserAccountStatusFilter.All,
            new UserAdministrationFilter(LastLoginFrom: day, LastLoginTo: day), CancellationToken.None);
        (IReadOnlyList<UserAdminReadModel> lowerBounded, _) = await repository.GetFilteredPagedReadModelsAsync(
            search: null, 1, 10, UserAccountStatusFilter.All,
            new UserAdministrationFilter(LastLoginFrom: day), CancellationToken.None);
        (IReadOnlyList<UserAdminReadModel> upperBounded, _) = await repository.GetFilteredPagedReadModelsAsync(
            search: null, 1, 10, UserAccountStatusFilter.All,
            new UserAdministrationFilter(LastLoginTo: day), CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(2, total),
            () => Assert.Equal(new[] { first.Id.Value, last.Id.Value }.Order(), bounded.Select(item => item.Id).Order()),
            () => Assert.Equal(3, lowerBounded.Count),
            () => Assert.Contains(lowerBounded, item => item.Id == after.Id.Value),
            () => Assert.Equal(3, upperBounded.Count),
            () => Assert.Contains(upperBounded, item => item.Id == before.Id.Value),
            () => Assert.Empty(context.ChangeTracker.Entries()));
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
        var repository = new UserAdministrationReadRepository(context.Users, context.UserRoles);
        var filter = new UserAdministrationFilter(LastActiveFrom: new DateOnly(2030, 1, 2), LastActiveTo: new DateOnly(2030, 1, 2));
        (IReadOnlyList<UserAdminReadModel> items, int total) = await repository.GetFilteredPagedReadModelsAsync(search: null, 1, 10, UserAccountStatusFilter.All, filter, CancellationToken.None);
        Assert.Equal(inside.Id.Value, Assert.Single(items).Id);
        Assert.Equal(1, total);
        Assert.Equal(date.AddDays(1).AddTicks(-10), items[0].LastActiveAtUtc);
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task GetFilteredPagedReadModelsAsync_CombinesRegistrationConfirmationAndRoleBeforePaging() {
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
        var repository = new UserAdministrationReadRepository(context.Users, context.UserRoles);
        var filter = new UserAdministrationFilter(new DateOnly(2026, 8, 1), new DateOnly(2026, 8, 1), RoleNames.Premium, EmailConfirmed: false);
        (IReadOnlyList<UserAdminReadModel> items, int total) = await repository.GetFilteredPagedReadModelsAsync(search: null, page: 2, limit: 1, UserAccountStatusFilter.Active, filter, CancellationToken.None);
        Assert.Equal(2, total);
        Assert.Equal(first.Id.Value, Assert.Single(items).Id);
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task GetFilteredPagedReadModelsAsync_RestrictsCandidateIdsBeforeCountingAndPaging() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var first = User.Create("candidate-first@example.com", "hash");
        var second = User.Create("candidate-second@example.com", "hash");
        var excluded = User.Create("candidate-excluded@example.com", "hash");
        context.Users.AddRange(first, second, excluded);
        var registered = new DateTime(2032, 1, 10, 0, 0, 0, DateTimeKind.Utc);
        context.Entry(first).Property(user => user.CreatedOnUtc).CurrentValue = registered.AddDays(2);
        context.Entry(excluded).Property(user => user.CreatedOnUtc).CurrentValue = registered.AddDays(1);
        context.Entry(second).Property(user => user.CreatedOnUtc).CurrentValue = registered;
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var repository = new UserAdministrationReadRepository(context.Users, context.UserRoles);
        var filter = new UserAdministrationFilter(IncludedUserIds: new[] { first.Id, second.Id });

        (IReadOnlyList<UserAdminReadModel> items, int total) = await repository.GetFilteredPagedReadModelsAsync(
            "candidate-", page: 2, limit: 1, UserAccountStatusFilter.Active, filter, CancellationToken.None);
        (IReadOnlyList<UserAdminReadModel> emptyItems, int emptyTotal) = await repository.GetFilteredPagedReadModelsAsync(
            search: null, page: 1, limit: 20, UserAccountStatusFilter.Active,
            filter with { IncludedUserIds = Array.Empty<UserId>() }, CancellationToken.None);

        Assert.Equal(second.Id.Value, Assert.Single(items).Id);
        Assert.Multiple(
            () => Assert.Equal(2, total),
            () => Assert.Empty(emptyItems),
            () => Assert.Equal(0, emptyTotal),
            () => Assert.Empty(context.ChangeTracker.Entries()));
    }

    [RequiresDockerFact]
    public async Task GetPagedReadModelsAsync_PreservesStatusOrderingPagingAndDetachedRoles() {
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
        var reader = new UserAdministrationReadRepository(context.Users, context.UserRoles);

        (IReadOnlyList<UserAdminReadModel> first, int total) = await reader.GetPagedReadModelsAsync(search: null, page: 1, limit: 1, UserAccountStatusFilter.Active);
        UserAdminReadModel firstItem = Assert.Single(first);
        Assert.Multiple(
            () => Assert.Equal(2, total),
            () => Assert.Equal(newest.Id.Value, firstItem.Id),
            () => Assert.Equal([RoleNames.Premium], firstItem.Roles));
        Assert.Equal(oldest.Id.Value, Assert.Single((await reader.GetPagedReadModelsAsync(search: null, page: 2, limit: 1, UserAccountStatusFilter.Active)).Items).Id);
        Assert.Equal(inactive.Id.Value, Assert.Single((await reader.GetPagedReadModelsAsync(search: null, page: 1, limit: 10, UserAccountStatusFilter.Inactive)).Items).Id);
        Assert.Equal(deleted.Id.Value, Assert.Single((await reader.GetPagedReadModelsAsync(search: null, page: 1, limit: 10, UserAccountStatusFilter.Deleted)).Items).Id);
        Assert.Equal(new[] { deleted.Id.Value, newest.Id.Value, inactive.Id.Value, oldest.Id.Value },
            (await reader.GetPagedReadModelsAsync(search: null, page: 1, limit: 10, UserAccountStatusFilter.All)).Items.Select(user => user.Id));
        Assert.Equal(4, (await reader.GetPagedReadModelsAsync(search: null, page: 1, limit: 10, (UserAccountStatusFilter)999)).TotalItems);
        Assert.Equal(2, (await reader.GetPagedAsync(search: null, page: 1, limit: 10, includeDeleted: false)).TotalItems);
        Assert.Equal(4, (await reader.GetPagedAsync(search: null, page: 1, limit: 10, includeDeleted: true)).TotalItems);
        (IReadOnlyList<UserAdminReadModel> beyondEnd, int beyondTotal) = await reader.GetPagedReadModelsAsync(search: null, page: 20, limit: 10, UserAccountStatusFilter.All);
        Assert.Multiple(
            () => Assert.Empty(beyondEnd),
            () => Assert.Equal(4, beyondTotal),
            () => Assert.Empty(context.ChangeTracker.Entries()));
    }

    [RequiresDockerFact]
    public async Task GetPagedReadModelsAsync_EscapesPercentUnderscoreAndBackslashInProfileSearch() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var literal = User.Create("literal@example.com", "hash");
        literal.UpdatePersonalInfo(firstName: @"Mix_%\Value");
        var wildcardLookalike = User.Create("other@example.com", "hash");
        wildcardLookalike.UpdatePersonalInfo(firstName: "MixXXValue");
        context.Users.AddRange(literal, wildcardLookalike);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var reader = new UserAdministrationReadRepository(context.Users, context.UserRoles);

        foreach (string term in new[] { "_", "%", @"\", @"  mix_%\value  " }) {
            (IReadOnlyList<UserAdminReadModel> items, int total) = await reader.GetPagedReadModelsAsync(search: term, page: 1, limit: 10, UserAccountStatusFilter.All);
            Assert.Equal(literal.Id.Value, Assert.Single(items).Id);
            Assert.Equal(1, total);
        }

        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task GetByIdIncludingDeletedReadModelAsync_UsesPersistedProfileAndRolesWithoutGoalHistory() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("profile@example.com", "hash", hasPassword: false);
        user.UpdatePersonalInfo(username: "profile-user", firstName: "Saved", lastName: "Profile", birthDate: new DateTime(1990, 1, 1, 0, 0, 0, DateTimeKind.Utc), gender: "M", weight: 80, height: 180);
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, Language: "ru", Theme: "dark"));
        user.LinkTelegram(456789);
        user.StartWeightGoal(70, 80, DateTime.UtcNow);
        user.StartWaistGoal(80, 90, DateTime.UtcNow);
        var deleted = User.Create("deleted-profile@example.com", "hash");
        deleted.MarkDeleted(DateTime.UtcNow);
        context.Users.AddRange(user, deleted);
        Role premium = await context.Roles.SingleAsync(role => role.Name == RoleNames.Premium);
        Role support = await context.Roles.SingleAsync(role => role.Name == RoleNames.Support);
        context.UserRoles.AddRange(new UserRole(user.Id, premium.Id), new UserRole(user.Id, support.Id));
        await context.SaveChangesAsync();
        user.UpdatePersonalInfo(firstName: "Unsaved");
        var reader = new UserAdministrationReadRepository(context.Users, context.UserRoles);

        UserAdminReadModel? model = await reader.GetByIdIncludingDeletedReadModelAsync(user.Id);
        Assert.NotNull(model);
        Assert.Multiple(
            () => Assert.Equal(user.Id.Value, model.Id),
            () => Assert.Equal(user.Email, model.Email),
            () => Assert.False(model.HasPassword),
            () => Assert.Equal("Saved", model.FirstName),
            () => Assert.Equal("Profile", model.LastName),
            () => Assert.Equal("profile-user", model.Username),
            () => Assert.Equal(user.BirthDate, model.BirthDate),
            () => Assert.Equal(user.Gender, model.Gender),
            () => Assert.Equal(user.WeightKg, model.WeightKg),
            () => Assert.Equal(user.HeightCm, model.HeightCm),
            () => Assert.Equal(user.DesiredWeightKg, model.DesiredWeightKg),
            () => Assert.Equal(user.DesiredWaistCm, model.DesiredWaistCm),
            () => Assert.Equal(user.ActivityLevel.ToString(), model.ActivityLevel),
            () => Assert.Equal("ru", model.Language),
            () => Assert.Equal("dark", model.Theme),
            () => Assert.Equal(user.TelegramUserId, model.TelegramUserId),
            () => Assert.Equal(user.AiInputTokenLimit, model.AiInputTokenLimit),
            () => Assert.Equal(user.AiOutputTokenLimit, model.AiOutputTokenLimit),
            () => Assert.Equal(new[] { RoleNames.Premium, RoleNames.Support }.Order(StringComparer.Ordinal), model.Roles.Order(StringComparer.Ordinal)));
        Assert.Equal("Unsaved", user.FirstName);
        Assert.Same(user, context.Entry(user).Entity);
        Assert.Null(await reader.GetByIdIncludingDeletedReadModelAsync(UserId.New()));
        UserAdminReadModel? deletedModel = await reader.GetByIdIncludingDeletedReadModelAsync(deleted.Id);
        Assert.NotNull(deletedModel);
        Assert.NotNull(deletedModel.DeletedAt);

        context.ChangeTracker.Clear();
        User detached = Assert.Single((await reader.GetPagedAsync(search: user.Email, page: 1, limit: 10, includeDeleted: false)).Items);
        Assert.Multiple(
            () => Assert.Empty(detached.WeightGoals),
            () => Assert.Empty(detached.WaistGoals),
            () => Assert.Equal(2, detached.UserRoles.Count),
            () => Assert.Empty(context.ChangeTracker.Entries()));
    }

    [RequiresDockerFact]
    public async Task GetAdminDashboardSummaryReadModelsAsync_PreservesPremiumAndRecentUserSemantics() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var active = User.Create("active-summary@example.com", "hash");
        var inactivePremium = User.Create("inactive-summary@example.com", "hash");
        var deletedPremium = User.Create("deleted-summary@example.com", "hash");
        inactivePremium.Deactivate();
        deletedPremium.MarkDeleted(DateTime.UtcNow);
        context.Users.AddRange(active, inactivePremium, deletedPremium);
        DateTime start = new(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        context.Entry(active).Property(user => user.CreatedOnUtc).CurrentValue = start;
        context.Entry(inactivePremium).Property(user => user.CreatedOnUtc).CurrentValue = start.AddDays(1);
        context.Entry(deletedPremium).Property(user => user.CreatedOnUtc).CurrentValue = start.AddDays(2);
        Role premium = await context.Roles.SingleAsync(role => role.Name == RoleNames.Premium);
        context.UserRoles.AddRange(new UserRole(inactivePremium.Id, premium.Id), new UserRole(deletedPremium.Id, premium.Id));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var reader = new UserAdministrationReadRepository(context.Users, context.UserRoles);

        (int totalUsers, int activeUsers, int premiumUsers, int deletedUsers, IReadOnlyList<UserAdminReadModel> recentUsers) = await reader.GetAdminDashboardSummaryReadModelsAsync(10);
        Assert.Multiple(
            () => Assert.Equal(3, totalUsers),
            () => Assert.Equal(1, activeUsers),
            () => Assert.Equal(2, premiumUsers),
            () => Assert.Equal(1, deletedUsers),
            () => Assert.Equal(new[] { inactivePremium.Id.Value, active.Id.Value }, recentUsers.Select(user => user.Id)),
            () => Assert.Empty(context.ChangeTracker.Entries()));
        Assert.Equal(inactivePremium.Id.Value, Assert.Single((await reader.GetAdminDashboardSummaryReadModelsAsync(1)).RecentUsers).Id);
        (int noRecentTotal, int noRecentActive, int noRecentPremium, int noRecentDeleted, IReadOnlyList<UserAdminReadModel> noRecentUsers) = await reader.GetAdminDashboardSummaryReadModelsAsync(0);
        Assert.Multiple(
            () => Assert.Empty(noRecentUsers),
            () => Assert.Equal(3, noRecentTotal),
            () => Assert.Equal(1, noRecentActive),
            () => Assert.Equal(2, noRecentPremium),
            () => Assert.Equal(1, noRecentDeleted));
    }

    [RequiresDockerFact]
    public async Task EmptyReads_ReturnZeroAndPropagateCancellationAcrossBothPorts() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var reader = new UserAdministrationReadRepository(context.Users, context.UserRoles);
        (int totalUsers, int activeUsers, int premiumUsers, int deletedUsers, IReadOnlyList<UserAdminReadModel> recentUsers) = await reader.GetAdminDashboardSummaryReadModelsAsync(10);
        Assert.Multiple(
            () => Assert.Equal(0, totalUsers),
            () => Assert.Equal(0, activeUsers),
            () => Assert.Equal(0, premiumUsers),
            () => Assert.Equal(0, deletedUsers),
            () => Assert.Empty(recentUsers));
        Assert.Empty((await reader.GetPagedReadModelsAsync(search: null, page: 1, limit: 10, UserAccountStatusFilter.All)).Items);
        Assert.Null(await reader.GetByIdIncludingDeletedReadModelAsync(UserId.New()));
        using var cancellation = new CancellationTokenSource();
        await cancellation.CancelAsync();
        CancellationToken token = cancellation.Token;

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => reader.GetByIdIncludingDeletedReadModelAsync(UserId.New(), token));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => reader.GetPagedAsync(search: null, page: 1, limit: 10, includeDeleted: false, token));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => reader.GetPagedAsync(search: null, page: 1, limit: 10, UserAccountStatusFilter.All, token));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => reader.GetPagedReadModelsAsync(search: null, page: 1, limit: 10, UserAccountStatusFilter.All, token));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => reader.GetAdminDashboardSummaryAsync(10, token));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => reader.GetAdminDashboardSummaryReadModelsAsync(10, token));
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task GetPagedAsync_NormalizesPagingAndEscapesLikePattern() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var matchingUser = User.Create("100%real@example.com", "hash");
        matchingUser.UpdatePersonalInfo(new UserPersonalInfoUpdate(Username: "special_user"));
        var otherUser = User.Create("1000real@example.com", "hash");
        otherUser.UpdatePersonalInfo(new UserPersonalInfoUpdate(Username: "plain_user"));
        context.Users.AddRange(matchingUser, otherUser);
        await context.SaveChangesAsync();

        var repository = new UserAdministrationReadRepository(context.Users, context.UserRoles);

        (IReadOnlyList<User>? items, int totalItems) = await repository.GetPagedAsync(
            search: "100%real",
            page: 0,
            limit: 0,
            includeDeleted: false);

        User item = Assert.Single(items);
        Assert.Equal(1, totalItems);
        Assert.Equal(matchingUser.Id, item.Id);
    }

    [RequiresDockerFact]
    public async Task GetPagedAsync_ReturnsPagedUsersWithRolesLoaded() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        Role premiumRole = await context.Roles.SingleAsync(role => role.Name == RoleNames.Premium);
        var user = User.Create($"paged-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        context.UserRoles.Add(new UserRole(user.Id, premiumRole.Id));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var repository = new UserAdministrationReadRepository(context.Users, context.UserRoles);

        (IReadOnlyList<User>? items, int totalItems) = await repository.GetPagedAsync(
            search: user.Email,
            page: 1,
            limit: 10,
            includeDeleted: false);

        User item = Assert.Single(items);
        Assert.Equal(1, totalItems);
        Assert.Single(item.UserRoles);
        Assert.Equal(RoleNames.Premium, item.UserRoles.Single().Role.Name);
        Assert.Equal(EntityState.Detached, context.Entry(item).State);
    }

    [RequiresDockerFact]
    public async Task GetAdminDashboardSummaryAsync_CountsPremiumAndSkipsDeletedInRecentUsers() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        Role premiumRole = await context.Roles.SingleAsync(role => role.Name == RoleNames.Premium);
        var firstUser = User.Create("first@example.com", "hash");
        var premiumUser = User.Create("premium@example.com", "hash");
        var deletedUser = User.Create("deleted@example.com", "hash");
        deletedUser.MarkDeleted(DateTime.UtcNow);

        context.Users.AddRange(firstUser, premiumUser, deletedUser);
        context.UserRoles.Add(new UserRole(premiumUser.Id, premiumRole.Id));
        await context.SaveChangesAsync();

        var repository = new UserAdministrationReadRepository(context.Users, context.UserRoles);

        (int totalUsers, int activeUsers, int premiumUsers, int deletedUsers, IReadOnlyList<User> recentUsers) = await repository.GetAdminDashboardSummaryAsync(recentLimit: 10);

        Assert.Equal(3, totalUsers);
        Assert.Equal(2, activeUsers);
        Assert.Equal(1, premiumUsers);
        Assert.Equal(1, deletedUsers);
        Assert.Equal(2, recentUsers.Count);
        Assert.DoesNotContain(recentUsers, user => user.Id == deletedUser.Id);
    }

}
