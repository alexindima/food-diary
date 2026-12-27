using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Common;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Billing.Application.Services;

internal sealed class BillingSubscriptionActivation(
    IBillingTransactionLock transactionLock,
    IBillingSubscriptionWriteRepository subscriptions,
    TimeProvider clock) : IUserSubscriptionActivation {
    public async Task<UserSubscriptionAccess?> ReconcileAsync(
        UserId userId, bool hasPremiumRole, DateTime? accessEndsAtUtc, CancellationToken cancellationToken) {
        // The same user key orders activation with first payments, renewals and refunds, even without a subscription yet.
        await transactionLock.AcquireAsync(BillingOperationLockKeys.ForUser(userId.Value), cancellationToken);
        BillingSubscription? subscription = await subscriptions.GetByUserIdAsync(userId, cancellationToken);
        if (subscription is null) {
            return null;
        }

        DateTime now = clock.GetUtcNow().UtcDateTime;
        bool granted = BillingPremiumAccessPolicy.GrantsPremiumAccess(
            subscription.Status, subscription.CurrentPeriodEndUtc, now, subscription.Provider);
        bool hasEffectiveRole = BillingPremiumRolePolicy.HasEffectiveRole(hasPremiumRole, accessEndsAtUtc, now);
        UserSubscriptionAccess? access = BillingPremiumRolePolicy.Resolve(subscription, granted, hasEffectiveRole);
        if (access is not null && subscription.PremiumRoleManagedByBilling != access.Granted) {
            subscription.MarkPremiumRoleManagedByBilling(access.Granted, now);
            await subscriptions.UpdateAsync(subscription, cancellationToken);
        }
        return access;
    }
}
