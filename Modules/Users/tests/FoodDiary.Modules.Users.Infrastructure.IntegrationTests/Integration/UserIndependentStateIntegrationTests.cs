using NSubstitute;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Infrastructure.Persistence.Users;
using FoodDiary.Persistence.Runtime;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FoodDiary.Modules.Users.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class UserIndependentStateIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task EmailLogin_EligibilityUsesOnlyPersistedStateAndReservesUnavailableAddresses() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var member = User.Create("member@example.test", "hash");
        member.SetLanguage("ru");
        member.CompleteEmailVerification();
        var admin = User.Create("admin@example.test", "hash");
        admin.CompleteEmailVerification();
        Role role = await seed.Roles.SingleAsync(item => item.Name == RoleNames.Admin);
        admin.ReplaceRoles([role]);
        var unverified = User.Create("unverified@example.test", "hash");
        seed.Users.AddRange(member, admin, unverified);
        await seed.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(seed.Database.GetConnectionString()!);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        EmailLoginAccountStore store = ActivatorUtilities.CreateInstance<EmailLoginAccountStore>(scope.ServiceProvider);

        Assert.Null(await store.FindAsync("unused@example.test", CancellationToken.None));
        Assert.False((await store.FindAsync(admin.Email!, CancellationToken.None))!.IsEligible);
        Assert.False((await store.FindAsync(unverified.Email!, CancellationToken.None))!.IsEligible);
        Assert.True((await store.FindAsync(member.Email!, CancellationToken.None))!.IsEligible);
        Assert.Equal("ru", (await store.FindAsync(member.Email!, CancellationToken.None))!.Language);
        Assert.Empty(scope.ServiceProvider.GetRequiredService<UsersDbContext>().ChangeTracker.Entries());
        member.MarkDeleted(DateTime.UtcNow);
        await seed.SaveChangesAsync();
        Assert.False((await store.FindAsync(member.Email!, CancellationToken.None))!.IsEligible);
    }

    [RequiresDockerFact]
    public async Task EmailLogin_LocksOnlyTheProvenOwnerUntilTheCallerCommits() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var member = User.Create("owner@example.test", "hash");
        member.CompleteEmailVerification();
        var other = User.Create("unrelated@example.test", "hash");
        seed.Users.AddRange(member, other);
        await seed.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(seed.Database.GetConnectionString()!);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        EmailLoginAccountStore store = ActivatorUtilities.CreateInstance<EmailLoginAccountStore>(scope.ServiceProvider);
        IAtomicCommandExecutor executor = scope.ServiceProvider.GetRequiredService<IAtomicCommandExecutor>();

        await Assert.ThrowsAsync<InvalidOperationException>(() => store.LockAsync(member.Id, CancellationToken.None));
        await executor.ExecuteAsync(async token => {
            await store.LockAsync(member.Id, token);
            Assert.True((await store.FindAsync(member.Email!, token))!.IsEligible);
            Assert.Equal([other.Id.Value], await UnlockedRowsAsync(token));
            return true;
        });
        Assert.Equal(2, (await UnlockedRowsAsync(CancellationToken.None)).Length);

        Task<Guid[]> UnlockedRowsAsync(CancellationToken token) => seed.Database.SqlQuery<Guid>($"""
            SELECT "Id" AS "Value" FROM "Users" WHERE "Id" IN ({member.Id.Value}, {other.Id.Value}) FOR UPDATE SKIP LOCKED
            """).ToArrayAsync(token);
    }

    [RequiresDockerFact]
    public async Task EmailLogin_ConcurrentRegistrationConflictsDoNotLeakTheEmailOrAttachToAnotherUser() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        const string email = "claimed@example.test";
        var winner = User.Create(email, "password-hash");
        seed.Users.Add(winner);
        await seed.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(seed.Database.GetConnectionString()!);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        var contender = User.Create(email, "placeholder-hash", hasPassword: false);
        contender.CompleteEmailVerification();
        scope.ServiceProvider.GetRequiredService<UsersDbContext>().Users.Add(contender);

        DbUpdateConcurrencyException conflict = await Assert.ThrowsAsync<DbUpdateConcurrencyException>(
            () => scope.ServiceProvider.GetRequiredService<IUnitOfWork>().SaveChangesAsync());
        Assert.Null(conflict.InnerException);
        Assert.DoesNotContain(email, conflict.ToString(), StringComparison.Ordinal);
        User persisted = await seed.Users.AsNoTracking().SingleAsync(item => item.Email == email);
        Assert.Equal(winner.Id, persisted.Id);
        Assert.False(persisted.IsEmailConfirmed);
    }

    [RequiresDockerFact]
    public async Task PreferencesNutritionAndAuthenticationActivity_HaveIndependentConcurrencyVersions() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("independent-state@example.com", "hash");
        seed.Users.Add(user);
        await seed.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(seed.Database.GetConnectionString()!);
        await using AsyncServiceScope preferences = provider.CreateAsyncScope();
        await using AsyncServiceScope nutrition = provider.CreateAsyncScope();
        await using AsyncServiceScope authentication = provider.CreateAsyncScope();
        User preferencesUser = await GetUserAsync(preferences);
        User nutritionUser = await GetUserAsync(nutrition);
        User authenticationUser = await GetUserAsync(authentication);
        preferencesUser.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, Theme: "dark"));
        nutritionUser.UpdateGoals(dailyCalorieTarget: 2100);
        authenticationUser.RecordAuthenticationActivity(DateTime.UtcNow);
        await authentication.ServiceProvider.GetRequiredService<IUnitOfWork>().SaveChangesAsync();
        await preferences.ServiceProvider.GetRequiredService<IUnitOfWork>().SaveChangesAsync();
        await nutrition.ServiceProvider.GetRequiredService<IUnitOfWork>().SaveChangesAsync();
        seed.ChangeTracker.Clear();
        User persisted = await seed.Users.SingleAsync();
        Assert.Equal("dark", persisted.Theme);
        Assert.Equal(2100, persisted.DailyCalorieTarget);
        Assert.NotNull(persisted.LastLoginAtUtc);
        Assert.NotNull(persisted.Preferences.ModifiedOnUtc);
        Assert.NotNull(persisted.NutritionProfile.ModifiedOnUtc);
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ConflictingWritesToTheSameState_StillFail(bool nutritionState) {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        seed.Users.Add(User.Create("same-state@example.com", "hash"));
        await seed.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(seed.Database.GetConnectionString()!);
        await using AsyncServiceScope first = provider.CreateAsyncScope();
        await using AsyncServiceScope second = provider.CreateAsyncScope();
        User firstUser = await GetUserAsync(first);
        User secondUser = await GetUserAsync(second);
        if (nutritionState) {
            firstUser.UpdateGoals(dailyCalorieTarget: 2000);
            secondUser.UpdateGoals(dailyCalorieTarget: 2200);
        } else {
            firstUser.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, Theme: "dark"));
            secondUser.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, Theme: "leaf"));
        }
        await first.ServiceProvider.GetRequiredService<IUnitOfWork>().SaveChangesAsync();
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => second.ServiceProvider.GetRequiredService<IUnitOfWork>().SaveChangesAsync());
    }

    [RequiresDockerTheory]
    [InlineData("deleted")]
    [InlineData("inactive")]
    [InlineData("credentials")]
    public async Task AccountRevocation_PreventsPreviouslyLoadedProfileWrites(string revocation) {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("revoked-state@example.com", "hash");
        seed.Users.Add(user);
        await seed.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(seed.Database.GetConnectionString()!);
        await using AsyncServiceScope stale = provider.CreateAsyncScope();
        User staleUser = await GetUserAsync(stale);
        staleUser.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, Theme: "dark"));
        switch (revocation) {
            case "deleted": user.MarkDeleted(DateTime.UtcNow); break;
            case "inactive": user.Deactivate(); break;
            default: user.UpdatePassword("changed-hash"); break;
        }
        await seed.SaveChangesAsync();
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => stale.ServiceProvider.GetRequiredService<IUnitOfWork>().SaveChangesAsync());
        seed.ChangeTracker.Clear();
        Assert.Equal("ocean", await seed.Users.Select(account => account.Preferences.Theme).SingleAsync());
    }

    private static Task<User> GetUserAsync(AsyncServiceScope scope) => scope.ServiceProvider.GetRequiredService<UsersDbContext>().Users.SingleAsync();

    private static ServiceProvider CreateProvider(string connectionString) {
        var services = new ServiceCollection();
        services.AddPersistenceRuntime(new ConfigurationBuilder().AddInMemoryCollection(
            new Dictionary<string, string?>(StringComparer.Ordinal) { ["ConnectionStrings:DefaultConnection"] = connectionString }).Build());
        services.AddUsersPersistence();
        services.Replace(ServiceDescriptor.Singleton(Substitute.For<IDomainEventPublisher>()));
        return services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
    }
}
