using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Contracts.Commands.EnsureUserPremiumRole;
using FoodDiary.Modules.Users.Contracts.Commands.RemoveUserPremiumRole;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Billing.Domain.Entities;

namespace FoodDiary.Modules.Billing.Application.Services;

public sealed class BillingAccessService(
    ISender billingUserContextService,
    IBillingSubscriptionWriteRepository billingSubscriptionRepository,
    TimeProvider dateTimeProvider) {
    public async Task EnsurePremiumRoleAsync(
        UserBillingProfileModel user,
        BillingSubscription subscription,
        bool shouldHavePremium,
        CancellationToken cancellationToken) {
        DateTime nowUtc = dateTimeProvider.GetUtcNow().UtcDateTime;
        bool hasEffectiveRole = BillingPremiumRolePolicy.HasEffectiveRole(user.HasPaidPremium, user.PremiumAccessEndsAtUtc, nowUtc);
        UserSubscriptionAccess? access = BillingPremiumRolePolicy.Resolve(subscription, shouldHavePremium, hasEffectiveRole);
        if (access is null) {
            return;
        }

        if (access.Granted) {
            await billingUserContextService.Send(new EnsureUserPremiumRoleCommand(user.UserId, access.EndsAtUtc), cancellationToken);
        } else if (hasEffectiveRole) {
            await RevokeManagedPremiumRoleAsync(subscription, cancellationToken);
            return;
        }

        // Expired memberships no longer grant access. Releasing ownership alone must not invalidate the session.
        if (subscription.PremiumRoleManagedByBilling != access.Granted || (access.Granted && !hasEffectiveRole)) {
            subscription.MarkPremiumRoleManagedByBilling(access.Granted, nowUtc);
            await billingSubscriptionRepository.UpdateAsync(subscription, cancellationToken);
        }
    }

    public async Task RevokeManagedPremiumRoleAsync(BillingSubscription subscription, CancellationToken cancellationToken) {
        if (!subscription.PremiumRoleManagedByBilling) {
            return;
        }

        await billingUserContextService.Send(new RemoveUserPremiumRoleCommand(UserId: subscription.UserId), cancellationToken);
        subscription.MarkPremiumRoleManagedByBilling(value: false, dateTimeProvider.GetUtcNow().UtcDateTime);
        await billingSubscriptionRepository.UpdateAsync(subscription, cancellationToken);
    }

    public bool ShouldHavePremiumAccess(string status, DateTime? currentPeriodEndUtc, string? provider = null) =>
        BillingPremiumAccessPolicy.GrantsPremiumAccess(status, currentPeriodEndUtc, dateTimeProvider.GetUtcNow().UtcDateTime, provider);
}
