using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Billing.Application.Common;

internal readonly struct BillingPremiumAccessSnapshot {
    private BillingPremiumAccessSnapshot(
        bool hasPremiumRoleAccess, bool hasSubscriptionAccess, bool isTrialActive, bool isManualPremiumActive) {
        HasPremiumRoleAccess = hasPremiumRoleAccess;
        HasSubscriptionAccess = hasSubscriptionAccess;
        IsTrialActive = isTrialActive;
        IsManualPremiumActive = isManualPremiumActive;
    }

    public bool HasPremiumRoleAccess { get; }
    public bool HasSubscriptionAccess { get; }
    public bool IsTrialActive { get; }
    public bool IsManualPremiumActive { get; }
    public bool IsPremium => HasPremiumRoleAccess || HasSubscriptionAccess || IsTrialActive || IsManualPremiumActive;

    public static BillingPremiumAccessSnapshot Evaluate(
        UserBillingProfileModel user, BillingSubscriptionOverviewReadModel? subscription, DateTime nowUtc) =>
        new(
            BillingPremiumRolePolicy.HasEffectiveRole(user.HasPaidPremium, user.PremiumAccessEndsAtUtc, nowUtc),
            BillingPremiumAccessPolicy.GrantsPremiumAccess(subscription?.Status, subscription?.CurrentPeriodEndUtc, nowUtc, subscription?.Provider),
            user.PremiumTrialStartedAtUtc <= nowUtc && user.PremiumTrialEndsAtUtc > nowUtc,
            user.ManualPremiumEndsAtUtc > nowUtc);
}
