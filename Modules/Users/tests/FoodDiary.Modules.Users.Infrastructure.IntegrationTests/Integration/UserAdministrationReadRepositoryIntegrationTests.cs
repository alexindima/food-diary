using FoodDiary.Infrastructure.IntegrationTests.Integration;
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
    public async Task GetByIdIncludingDeletedReadModelAsync_UsesPersistedProfileAndRolesWithoutGoalHistory() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("profile@example.com", "hash", hasPassword: false);
        user.UpdatePersonalInfo(firstName: "Saved", lastName: "Profile", birthDate: new DateTime(1990, 1, 1, 0, 0, 0, DateTimeKind.Utc), gender: "M", weight: 80, height: 180);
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
            () => Assert.Equal(user.BirthDate, model.BirthDate),
            () => Assert.Equal(user.Gender, model.Gender),
            () => Assert.Equal(user.WeightKg, model.WeightKg),
            () => Assert.Equal(user.HeightCm, model.HeightCm),
            () => Assert.Equal(user.DesiredWeightKg, model.DesiredWeightKg),
            () => Assert.Equal(user.DesiredWaistCm, model.DesiredWaistCm),
            () => Assert.Equal(user.ActivityLevel?.ToString(), model.ActivityLevel),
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
        UserAdminReadModel? detached = await reader.GetByIdIncludingDeletedReadModelAsync(user.Id);
        Assert.NotNull(detached);
        Assert.Equal(2, detached.Roles.Length);
        Assert.Empty(context.ChangeTracker.Entries());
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
    public async Task EmptyReads_ReturnZeroAndPropagateCancellation() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var reader = new UserAdministrationReadRepository(context.Users, context.UserRoles);
        (int totalUsers, int activeUsers, int premiumUsers, int deletedUsers, IReadOnlyList<UserAdminReadModel> recentUsers) = await reader.GetAdminDashboardSummaryReadModelsAsync(10);
        Assert.Multiple(
            () => Assert.Equal(0, totalUsers),
            () => Assert.Equal(0, activeUsers),
            () => Assert.Equal(0, premiumUsers),
            () => Assert.Equal(0, deletedUsers),
            () => Assert.Empty(recentUsers));
        Assert.Null(await reader.GetByIdIncludingDeletedReadModelAsync(UserId.New()));
        using var cancellation = new CancellationTokenSource();
        await cancellation.CancelAsync();
        CancellationToken token = cancellation.Token;

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => reader.GetByIdIncludingDeletedReadModelAsync(UserId.New(), token));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => reader.GetAdminDashboardSummaryReadModelsAsync(10, token));
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task GetAdminDashboardSummaryReadModelsAsync_CountsPremiumAndSkipsDeletedInRecentUsers() {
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

        (int totalUsers, int activeUsers, int premiumUsers, int deletedUsers, IReadOnlyList<UserAdminReadModel> recentUsers) = await repository.GetAdminDashboardSummaryReadModelsAsync(recentLimit: 10);

        Assert.Equal(3, totalUsers);
        Assert.Equal(2, activeUsers);
        Assert.Equal(1, premiumUsers);
        Assert.Equal(1, deletedUsers);
        Assert.Equal(2, recentUsers.Count);
        Assert.DoesNotContain(recentUsers, user => user.Id == deletedUser.Id.Value);
    }
}
