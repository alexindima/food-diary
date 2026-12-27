using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Billing.Application.Services;

internal static class BillingPremiumRolePolicy {
    public static bool HasEffectiveRole(bool hasPremiumRole, DateTime? roleEndsAtUtc, DateTime nowUtc) =>
        hasPremiumRole && (roleEndsAtUtc is null || roleEndsAtUtc > nowUtc);

    // null leaves an independently assigned role and its ownership untouched.
    public static UserSubscriptionAccess? Resolve(BillingSubscription subscription, bool granted, bool hasEffectiveRole) {
        if (!subscription.PremiumRoleManagedByBilling && (!granted || hasEffectiveRole)) {
            return null;
        }

        DateTime? end = granted
            ? BillingPremiumAccessPolicy.GetRoleEndUtc(subscription.Status, subscription.CurrentPeriodEndUtc, subscription.Provider)
            : null;
        return new UserSubscriptionAccess(granted, end);
    }
}
