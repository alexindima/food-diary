using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Infrastructure.Persistence.Users;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Users.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class FacebookIdentityIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task Lookup_SeparatesAppsAndIncludesDeletedOwnersWhileStatusReadsOnlyActivePersistedLinks() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        string subject = Guid.NewGuid().ToString("N");
        var first = User.CreateFacebook($"first-{subject}@example.test", "hash", "app-a", subject);
        var second = User.CreateFacebook($"second-{subject}@example.test", "hash", "app-b", subject);
        var google = User.Create($"google-{subject}@example.test", "hash");
        google.LinkGoogleIdentity("app-a", subject);
        context.Users.AddRange(first, second, google);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var reader = new UserAccessTokenSecurityReader(context.Users);
        Assert.True(await reader.HasFacebookIdentityAsync(first.Id, CancellationToken.None));
        Assert.False(await reader.HasFacebookIdentityAsync(google.Id, CancellationToken.None));
        Assert.Empty(context.ChangeTracker.Entries());

        var lookup = new UserRepository(context.Users, context.Set<UserRoleAuditEvent>());
        User? loaded = await lookup.GetByFacebookIdentityIncludingDeletedAsync("app-a", subject);
        Assert.NotNull(loaded);
        Assert.Equal(first.Id, loaded.Id);
        Assert.Same(loaded, await lookup.GetByFacebookIdentityIncludingDeletedAsync("app-a", subject));
        Assert.Null(await lookup.GetByFacebookIdentityIncludingDeletedAsync("app-a", "other"));
        User? other = await lookup.GetByFacebookIdentityIncludingDeletedAsync("app-b", subject);
        Assert.NotNull(other);
        Assert.Equal(second.Id, other.Id);
        loaded.MarkDeleted(DateTime.UtcNow);
        other.Deactivate();
        Assert.True(await reader.HasFacebookIdentityAsync(first.Id, CancellationToken.None));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        Assert.False(await reader.HasFacebookIdentityAsync(first.Id, CancellationToken.None));
        Assert.False(await reader.HasFacebookIdentityAsync(second.Id, CancellationToken.None));
        User? deleted = await lookup.GetByFacebookIdentityIncludingDeletedAsync("app-a", subject);
        Assert.NotNull(deleted);
        Assert.Equal(first.Id, deleted.Id);
        Assert.NotNull(deleted.DeletedAt);
    }

    [RequiresDockerFact]
    public async Task ConcurrentSignups_OnlyOneAppSubjectCanCommitAndTheLosingErrorHidesIdentifiers() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        DbContextOptions<FoodDiaryDbContext> options = ProtectedOptions(seed);
        await using var first = new FoodDiaryDbContext(options);
        await using var second = new FoodDiaryDbContext(options);
        string subject = Guid.NewGuid().ToString("N");
        first.Users.Add(User.CreateFacebook($"first-{subject}@example.test", "hash", "app", subject));
        second.Users.Add(User.CreateFacebook($"second-{subject}@example.test", "hash", "app", subject));

        bool[] results = await Task.WhenAll(TryCommitAsync(first, subject), TryCommitAsync(second, subject));

        Assert.Single(results, success => success);
        Assert.Equal(1, await seed.Users.CountAsync(user => user.FacebookAppId == "app" && user.FacebookSubject == subject));
    }

    [RequiresDockerFact]
    public async Task Signup_WhenAnotherRegistrationTakesEmail_LeavesTheExistingUserUnlinked() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        string email = $"facebook-race-{Guid.NewGuid():N}@example.test";
        var user = User.Create(email, "existing-hash");
        seed.Users.Add(user);
        await seed.SaveChangesAsync();
        await using var contender = new FoodDiaryDbContext(ProtectedOptions(seed));
        contender.Users.Add(User.CreateFacebook(email, "placeholder", "app", Guid.NewGuid().ToString("N")));

        Assert.False(await TryCommitAsync(contender, email));
        Assert.False(await new UserAccessTokenSecurityReader(seed.Users).HasFacebookIdentityAsync(user.Id, CancellationToken.None));
    }

    private static DbContextOptions<FoodDiaryDbContext> ProtectedOptions(FoodDiaryDbContext seed) =>
        new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(seed.Database.GetConnectionString())
            .AddInterceptors(new PasswordlessIdentityConflictInterceptor())
            .Options;

    private static async Task<bool> TryCommitAsync(FoodDiaryDbContext context, string privateValue) {
        try {
            await context.SaveChangesAsync();
            return true;
        } catch (DbUpdateConcurrencyException conflict) {
            Assert.Null(conflict.InnerException);
            Assert.DoesNotContain(privateValue, conflict.ToString(), StringComparison.Ordinal);
            return false;
        }
    }
}
