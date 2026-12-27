using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

public partial class BillingFeatureTests {
    [Theory]
    [InlineData(BillingProviderNames.Paddle, "trialing", true)]
    [InlineData(BillingProviderNames.Paddle, "past_due", true)]
    [InlineData(BillingProviderNames.Stripe, "past_due", true)]
    [InlineData(BillingProviderNames.TelegramStars, "active", true)]
    [InlineData(BillingProviderNames.Paddle, "active", false)]
    public async Task SubscriptionRole_PaymentAndReactivationMatchEligibilityAtPeriodEndAsync(
        string provider, string status, bool expires) {
        var user = User.Create("period@example.com", "hash");
        DateTime end = Now.AddDays(3);
        BillingSubscription subscription = CreateSubscriptionSnapshot(user, provider, "customer", "subscription", "payment",
            status, Now.AddDays(-1), end, "event", Now);
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var clock = new FixedDateTimeProvider(Now);
        var access = new BillingAccessService(new FakeUserRepository(user), subscriptions, clock);

        await access.EnsurePremiumRoleAsync(CreateBillingProfile(user), subscription,
            access.ShouldHavePremiumAccess(status, end, provider), CancellationToken.None);
        Assert.Contains(RoleNames.Premium, PrivilegesAt(user, end.AddTicks(-1)).Roles, StringComparer.Ordinal);
        Assert.Equal(!expires, PrivilegesAt(user, end).Roles.Contains(RoleNames.Premium, StringComparer.Ordinal));
        Assert.Equal(expires ? end : null, PrivilegesAt(user, Now).AccessTokenCapUtc);

        var activation = new BillingSubscriptionActivation(Substitute.For<IBillingTransactionLock>(), subscriptions, clock);
        UserSubscriptionAccess? restored = await activation.ReconcileAsync(user.Id, hasPremiumRole: false,
            accessEndsAtUtc: null, CancellationToken.None);
        Assert.NotNull(restored);
        Assert.True(restored.Granted);
        Assert.Equal(expires ? end : null, restored.EndsAtUtc);
    }

    [Theory]
    [InlineData(-1, true)]
    [InlineData(0, true)]
    [InlineData(1, false)]
    public async Task SubscriptionRole_PaymentAndReactivationRespectIndependentRoleExpiryAsync(
        int ticksUntilExpiry, bool takesOwnership) {
        User user = CreatePremiumUser("independent@example.com");
        DateTime roleEnd = Now.AddTicks(ticksUntilExpiry);
        user.SetPremiumAccessEnd(roleEnd);
        DateTime periodEnd = Now.AddDays(3);
        BillingSubscription Subscription() => CreateSubscriptionSnapshot(user, BillingProviderNames.Paddle,
            "customer", "subscription", "payment", "trialing", Now.AddDays(-1), periodEnd, "event", Now);
        BillingSubscription paid = Subscription();
        BillingSubscription reactivated = Subscription();
        var users = new FakeUserRepository(user);
        var clock = new FixedDateTimeProvider(Now);
        var access = new BillingAccessService(users, new InMemoryBillingSubscriptionRepository(paid), clock);
        var activation = new BillingSubscriptionActivation(Substitute.For<IBillingTransactionLock>(),
            new InMemoryBillingSubscriptionRepository(reactivated), clock);

        // A profile read just before expiry can still report an effective role.
        UserBillingProfileModel profile = CreateBillingProfile(user);
        Assert.True(profile.HasPaidPremium);
        await access.EnsurePremiumRoleAsync(profile, paid, shouldHavePremium: true, CancellationToken.None);
        UserSubscriptionAccess? result = await activation.ReconcileAsync(
            user.Id, hasPremiumRole: true, roleEnd, CancellationToken.None);

        Assert.Equal(takesOwnership, paid.PremiumRoleManagedByBilling);
        Assert.Equal(takesOwnership, reactivated.PremiumRoleManagedByBilling);
        Assert.Equal(takesOwnership ? 1 : 0, users.RoleMembershipWriteCount);
        Assert.Equal(takesOwnership ? periodEnd : roleEnd, user.PremiumAccessEndsAtUtc);
        if (takesOwnership) {
            Assert.NotNull(result);
            Assert.True(result.Granted);
            Assert.Equal(user.PremiumAccessEndsAtUtc, result.EndsAtUtc);
        } else {
            Assert.Null(result);
        }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task SubscriptionRole_ExpiredManagedRoleReleasesOwnershipWithoutSessionInvalidationAsync(
        bool profileReadBeforeExpiry) {
        User user = CreatePremiumUser("expired-managed@example.com");
        user.SetPremiumAccessEnd(Now);
        long version = user.SecurityVersion;
        BillingSubscription subscription = CreateSubscriptionSnapshot(user, BillingProviderNames.Paddle,
            "customer", "subscription", "payment", "trialing", Now.AddDays(-1), Now, "event", Now);
        subscription.MarkPremiumRoleManagedByBilling(value: true, Now.AddDays(-1));
        var users = new FakeUserRepository(user);
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var access = new BillingAccessService(users, subscriptions, new FixedDateTimeProvider(Now));
        UserBillingProfileModel profile = CreateBillingProfile(user) with { HasPaidPremium = profileReadBeforeExpiry };

        await access.EnsurePremiumRoleAsync(profile, subscription, shouldHavePremium: false, CancellationToken.None);
        await access.EnsurePremiumRoleAsync(profile, subscription, shouldHavePremium: false, CancellationToken.None);

        Assert.False(subscription.PremiumRoleManagedByBilling);
        Assert.Equal(1, subscriptions.UpdateCount);
        Assert.Equal(0, users.RoleMembershipWriteCount);
        Assert.Equal(version, user.SecurityVersion);
        Assert.DoesNotContain(RoleNames.Premium, PrivilegesAt(user, Now).Roles, StringComparer.Ordinal);
    }

    [Fact]
    public async Task SubscriptionRole_RenewalAndRevocationPreserveTheRemainingIndependentGrantsAsync() {
        var user = User.Create("overlap@example.com", "hash");
        user.StartPremiumTrial(Now, TimeSpan.FromDays(2));
        user.SetManualPremiumGrant(Now.AddDays(3), "Support extension");
        BillingSubscription subscription = CreateSubscriptionSnapshot(user, BillingProviderNames.Paddle, "customer", "subscription", "payment",
            "trialing", Now, Now.AddDays(1), "trial", Now);
        var access = new BillingAccessService(new FakeUserRepository(user), new InMemoryBillingSubscriptionRepository(subscription),
            new FixedDateTimeProvider(Now));

        await access.EnsurePremiumRoleAsync(CreateBillingProfile(user), subscription, shouldHavePremium: true, CancellationToken.None);
        Assert.Equal(Now.AddDays(3), PrivilegesAt(user, Now).AccessTokenCapUtc);
        subscription.ApplyProviderSnapshot(BillingProviderNames.Paddle, "subscription", "payment", "price", "monthly",
            "past_due", Now, Now.AddDays(5), cancelAtPeriodEnd: false, canceledAtUtc: null, trialStartUtc: null, trialEndUtc: null,
            "renewed", Now.AddMinutes(1));
        await access.EnsurePremiumRoleAsync(CreateBillingProfile(user), subscription, shouldHavePremium: true, CancellationToken.None);
        Assert.Equal(Now.AddDays(5), PrivilegesAt(user, Now).AccessTokenCapUtc);

        await access.RevokeManagedPremiumRoleAsync(subscription, CancellationToken.None);
        Assert.False(user.HasRole(RoleNames.Premium));
        Assert.Equal(Now.AddDays(3), PrivilegesAt(user, Now).AccessTokenCapUtc);
        Assert.DoesNotContain(RoleNames.Premium, PrivilegesAt(user, Now.AddDays(3)).Roles, StringComparer.Ordinal);
        user.SetManualPremiumGrant(endsAtUtc: null, reason: null);
        Assert.Equal(Now.AddDays(2), PrivilegesAt(user, Now).AccessTokenCapUtc);
        Assert.DoesNotContain(RoleNames.Premium, PrivilegesAt(user, Now.AddDays(2)).Roles, StringComparer.Ordinal);
    }

    private static (IReadOnlyCollection<string> Roles, DateTime? AccessTokenCapUtc) PrivilegesAt(User user, DateTime now) =>
        UserAuthenticationPrivileges.Evaluate(user.UserRoles.Select(item => item.Role.Name),
            user.PremiumTrialStartedAtUtc, user.PremiumTrialEndsAtUtc, now, user.PremiumAccessEndsAtUtc, user.ManualPremiumEndsAtUtc);
}
