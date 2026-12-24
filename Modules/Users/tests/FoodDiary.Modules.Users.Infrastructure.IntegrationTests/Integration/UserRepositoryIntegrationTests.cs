using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.ValueObjects;
using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Infrastructure.Persistence.Users;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace FoodDiary.Modules.Users.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class UserRepositoryIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task SurfaceStyle_RoundTripsAndSurvivesUnrelatedProfileUpdate() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"surface-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        User loaded = await context.Users.SingleAsync(item => item.Id == user.Id);
        Assert.Equal("normal", loaded.SurfaceStyle);
        loaded.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, SurfaceStyle: "matte"));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        loaded = await context.Users.SingleAsync(item => item.Id == user.Id);
        Assert.Equal("matte", loaded.SurfaceStyle);
        loaded.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, Theme: "dark"));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        loaded = await context.Users.SingleAsync(item => item.Id == user.Id);
        Assert.Equal("matte", loaded.SurfaceStyle);
        Assert.Equal("dark", loaded.Theme);
    }

    [RequiresDockerFact]
    public async Task SaveChangesAsync_WithConcurrentUserUpdates_RejectsStaleWriter() {
        string connectionString = await databaseFixture.CreateIsolatedDatabaseAsync();
        await using (FoodDiaryDbContext setupContext = databaseFixture.CreateDbContext(connectionString, enableRetries: true)) {
            await setupContext.Database.MigrateAsync();
            setupContext.Users.Add(User.Create("concurrency@example.com", "hash"));
            await setupContext.SaveChangesAsync();
        }

        await using FoodDiaryDbContext firstContext = databaseFixture.CreateDbContext(connectionString, enableRetries: true);
        await using FoodDiaryDbContext secondContext = databaseFixture.CreateDbContext(connectionString, enableRetries: true);
        User firstCopy = await firstContext.Users.SingleAsync(user => user.Email == "concurrency@example.com");
        User staleCopy = await secondContext.Users.SingleAsync(user => user.Email == "concurrency@example.com");
        firstCopy.UpdatePersonalInfo(new UserPersonalInfoUpdate(FirstName: "first-writer"));
        staleCopy.UpdatePersonalInfo(new UserPersonalInfoUpdate(FirstName: "stale-writer"));

        await firstContext.SaveChangesAsync();

        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => secondContext.SaveChangesAsync());
    }

    [RequiresDockerFact]
    public async Task GetByEmailAsync_ReturnsActiveNonDeletedUserWithRoles() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        Role premiumRole = await context.Roles.SingleAsync(role => role.Name == RoleNames.Premium);
        Role supportRole = await context.Roles.SingleAsync(role => role.Name == RoleNames.Support);
        var activeUser = User.Create("active@example.com", "hash");
        context.Users.Add(activeUser);
        context.UserRoles.AddRange(
            new UserRole(activeUser.Id, premiumRole.Id),
            new UserRole(activeUser.Id, supportRole.Id));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var repository = new UserRepository(context.Users, context.UserRoleAuditEvents);

        User? loaded = await repository.GetByEmailAsync("active@example.com");

        Assert.NotNull(loaded);
        Assert.Equal(activeUser.Id, loaded.Id);
        Assert.NotSame(activeUser, loaded);
        Assert.Equal(2, loaded.UserRoles.Count);
        Assert.All(loaded.UserRoles, membership => Assert.Multiple(
            () => Assert.Same(loaded, membership.User),
            () => Assert.Equal(activeUser.Id, membership.UserId),
            () => Assert.Equal(membership.Role.Id, membership.RoleId)));
        Assert.Contains(loaded.UserRoles, role => string.Equals(role.Role.Name, RoleNames.Premium, StringComparison.Ordinal));
        Assert.Contains(loaded.UserRoles, role => string.Equals(role.Role.Name, RoleNames.Support, StringComparison.Ordinal));
    }

    [RequiresDockerFact]
    public async Task GetByEmailAsync_DoesNotLoadGoalHistoryNeededOnlyByAggregateWorkflows() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"identity-query-{Guid.NewGuid():N}@example.com", "hash");
        DateTime startedAtUtc = DateTime.UtcNow;
        user.StartWeightGoal(70, 80, startedAtUtc);
        user.StartWaistGoal(80, 90, startedAtUtc);
        context.Users.Add(user);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var repository = new UserRepository(context.Users, context.UserRoleAuditEvents);

        Assert.NotNull(user.Email);
        User? loaded = await repository.GetByEmailAsync(user.Email);

        Assert.NotNull(loaded);
        Assert.Multiple(
            () => Assert.Empty(loaded.WeightGoals),
            () => Assert.Empty(loaded.WaistGoals));
    }

    [RequiresDockerFact]
    public async Task GetByIdAsync_LoadsGoalHistoryRequiredByAggregateWorkflows() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"aggregate-query-{Guid.NewGuid():N}@example.com", "hash");
        DateTime startedAtUtc = DateTime.UtcNow;
        user.StartWeightGoal(70, 80, startedAtUtc);
        user.StartWaistGoal(80, 90, startedAtUtc);
        context.Users.Add(user);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var repository = new UserRepository(context.Users, context.UserRoleAuditEvents);

        User? loaded = await repository.GetByIdAsync(user.Id);

        Assert.NotNull(loaded);
        Assert.Multiple(
            () => Assert.Single(loaded.WeightGoals),
            () => Assert.Single(loaded.WaistGoals));
    }

    [RequiresDockerFact]
    public async Task InvitationRoleGrant_WithoutTransaction_RefusesImmediateWrite() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"invitation-role-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var service = new UserRoleMembershipService(context.Database, context.Users, context.Roles, context.UserRoles);
        await Assert.ThrowsAsync<InvalidOperationException>(() => service.GrantAsync(user.Id, CancellationToken.None));

        Assert.False(await context.UserRoles.AnyAsync(membership => membership.UserId == user.Id));
        Assert.Equal(user.SecurityVersion, await context.Users.Where(candidate => candidate.Id == user.Id)
            .Select(candidate => candidate.SecurityVersion).SingleAsync());
    }

    [RequiresDockerFact]
    public async Task UserRoleMembershipService_EnsureRoleAsync_IsIdempotentForExistingUserRole() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        Role premiumRole = await context.Roles.SingleAsync(role => role.Name == RoleNames.Premium);
        var user = User.Create($"billing-role-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var service = new UserRoleMembershipService(context.Database, context.Users, context.Roles, context.UserRoles);

        await using (IDbContextTransaction transaction = await context.Database.BeginTransactionAsync()) {
            await service.EnsureRoleAsync(user.Id, RoleNames.Premium);
            await service.EnsureRoleAsync(user.Id, RoleNames.Premium);
            await transaction.CommitAsync();
        }

        long securityVersion = await context.Users.Where(candidate => candidate.Id == user.Id)
            .Select(candidate => candidate.SecurityVersion).SingleAsync();
        Assert.Equal(user.SecurityVersion + 1, securityVersion);

        int roleCount = await context.UserRoles.CountAsync(userRole =>
            userRole.UserId == user.Id &&
            userRole.RoleId == premiumRole.Id);
        Assert.Equal(1, roleCount);
    }

    [RequiresDockerFact]
    public async Task UpdateAsync_WhenUserIsDetached_AttachesForUpdate() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"detached-update-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();
        context.Entry(user).State = EntityState.Detached;
        user.UpdatePersonalInfo(new UserPersonalInfoUpdate(FirstName: "detached-user"));
        var repository = new UserRepository(context.Users, context.UserRoleAuditEvents);

        await repository.UpdateAsync(user);

        Assert.Equal(EntityState.Modified, context.Entry(user).State);
    }

    [RequiresDockerFact]
    public async Task UserRoleMembershipService_RemoveRoleAsync_IsIdempotentForMissingUserRole() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        Role premiumRole = await context.Roles.SingleAsync(role => role.Name == RoleNames.Premium);
        var user = User.Create($"billing-role-remove-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        context.UserRoles.Add(new UserRole(user.Id, premiumRole.Id));
        await context.SaveChangesAsync();

        var service = new UserRoleMembershipService(context.Database, context.Users, context.Roles, context.UserRoles);

        await using (IDbContextTransaction transaction = await context.Database.BeginTransactionAsync()) {
            await service.RemoveRoleAsync(user.Id, RoleNames.Premium);
            await service.RemoveRoleAsync(user.Id, RoleNames.Premium);
            await transaction.CommitAsync();
        }

        long securityVersion = await context.Users.Where(candidate => candidate.Id == user.Id)
            .Select(candidate => candidate.SecurityVersion).SingleAsync();
        Assert.Equal(user.SecurityVersion + 1, securityVersion);

        int roleCount = await context.UserRoles.CountAsync(userRole =>
            userRole.UserId == user.Id &&
            userRole.RoleId == premiumRole.Id);
        Assert.Equal(0, roleCount);
    }
}
