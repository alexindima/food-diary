using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Gamification.Infrastructure;
using FoodDiary.Modules.Users.Contracts.Commands.UpdateUserByAdministrator;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Infrastructure;
using FoodDiary.Persistence.Abstractions;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedBillingContextIntegrationTests {
    [RequiresDockerTheory]
    [InlineData(true, false)]
    [InlineData(false, false)]
    [InlineData(true, true)]
    [InlineData(false, true)]
    public async Task ActivatingAfterStarsPayment_ReturnsTimedRoleBeforeFirstSessionAndCommitsTogetherAsync(bool deleted, bool rollback) {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        DateTime now = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()).UtcDateTime;
        DateTime ends = now.AddDays(30);
        var user = User.Create("reactivate@example.test", "hash");
        user.LinkTelegram(123);
        if (deleted) {
            user.DeleteAccount(now);
        } else {
            user.Deactivate(now);
        }
        context.Users.Add(user);
        var subscription = BillingSubscription.CreatePending(user.Id, BillingProviderNames.TelegramStars, "customer", "stars", "monthly");
        subscription.ApplyProviderSnapshot(BillingProviderNames.TelegramStars, "invoice", "charge", "stars", "monthly",
            "active", now, ends, cancelAtPeriodEnd: false, canceledAtUtc: null, trialStartUtc: null, trialEndUtc: null, "paid", now);
        context.BillingSubscriptions.Add(subscription);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        await using ServiceProvider provider = CreateProvider(context, clock: TimeProvider.System, configure: AddActivationServices);
        IModuleTransactionCoordinator coordinator = provider.GetRequiredService<IModuleTransactionCoordinator>();
        long? issuedVersion = null;
        Result result = await coordinator.ExecuteAsync(async (_, token) => {
            if (deleted) {
                IUserAccountRestoration identity = provider.GetRequiredService<IUserAccountRestoration>();
                UserAuthenticationPrincipalModel principal = ResultAssert.Success(
                    await identity.RestoreAccountAsync(user.Email!, "password", now, token));
                Assert.Contains(RoleNames.Premium, principal.Roles, StringComparer.Ordinal);
                Assert.Equal(ends, principal.AccessTokenCapUtc);
                issuedVersion = principal.SecurityVersion;
            } else {
                var request = new UserAdminUpdateModel(user.Id, IsActive: true, IsEmailConfirmed: null, Roles: [],
                    Language: null, AiInputTokenLimit: null, AiOutputTokenLimit: null, ActorUserId: null, now);
                ISender sender = provider.GetRequiredService<ISender>();
                UserAdminReadModel account = ResultAssert.Success(await sender.Send(new UpdateUserByAdministratorCommand(request), token));
                Assert.Contains(RoleNames.Premium, account.Roles, StringComparer.Ordinal);
            }
            return rollback ? Result.Failure(new Error("Test.Rollback", "Rollback activation.")) : Result.Success();
        }, CancellationToken.None);

        Assert.Equal(rollback, result.IsFailure);
        User persisted = await context.Users.AsNoTracking().Include(account => account.UserRoles).ThenInclude(item => item.Role)
            .SingleAsync(account => account.Id == user.Id);
        Assert.Equal(!rollback, persisted.IsActive);
        Assert.Equal(!rollback, persisted.HasRole(RoleNames.Premium));
        Assert.Equal(rollback ? null : ends, persisted.PremiumAccessEndsAtUtc);
        Assert.Equal(!rollback, (await context.BillingSubscriptions.AsNoTracking().SingleAsync()).PremiumRoleManagedByBilling);
        Assert.Equal(rollback ? 0 : 1, await context.AchievementEvaluationOutbox.AsNoTracking()
            .CountAsync(message => message.UserId == user.Id));
        if (!rollback) {
            if (issuedVersion.HasValue) {
                Assert.Equal(issuedVersion, persisted.SecurityVersion);
            }
            IUserSessionPrincipalReader reader = provider.GetRequiredService<IUserSessionPrincipalReader>();
            UserSessionPrincipalModel expired = ResultAssert.Success(await reader.GetCurrentAsync(user.Id, ends));
            Assert.DoesNotContain(RoleNames.Premium, expired.Roles, StringComparer.Ordinal);
        }
    }

    private static void AddActivationServices(IServiceCollection services) {
        IPasswordHasher hasher = Substitute.For<IPasswordHasher>();
        hasher.Verify("password", "hash").Returns(returnThis: true);
        services.AddUsersModule();
        services.AddGamificationModule();
        services.AddSingleton(hasher);
        services.AddSingleton(Substitute.For<IUserSessionRevocationService>());
    }
}
