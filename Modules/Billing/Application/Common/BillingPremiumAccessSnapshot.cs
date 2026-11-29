using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Billing.Application.Common;

internal readonly record struct BillingPremiumAccessSnapshot(
    bool HasPremiumRoleAccess, bool HasSubscriptionAccess, bool IsTrialActive, bool IsManualPremiumActive) {
    public bool IsPremium => HasPremiumRoleAccess || HasSubscriptionAccess || IsTrialActive || IsManualPremiumActive;

    public static BillingPremiumAccessSnapshot Evaluate(
        UserBillingProfileModel user, BillingSubscriptionOverviewReadModel? subscription, DateTime nowUtc) =>
        new(
            user.HasPaidPremium,
            BillingPremiumAccessPolicy.GrantsPremiumAccess(subscription?.Status, subscription?.CurrentPeriodEndUtc, nowUtc, subscription?.Provider),
            user.PremiumTrialStartedAtUtc <= nowUtc && user.PremiumTrialEndsAtUtc > nowUtc,
            user.ManualPremiumEndsAtUtc > nowUtc);
}
