using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Domain.Contracts;

namespace FoodDiary.Modules.Admin.Application.Models;

public sealed record AdminUserPremiumAccessModel(
    bool HasSubscriptionAccess,
    DateTime? SubscriptionPeriodEndsAtUtc,
    bool HasRoleAccess,
    DateTime? RoleEndsAtUtc,
    bool HasManualAccess,
    DateTime? ManualGrantEndsAtUtc,
    bool HasTrialAccess,
    bool HasTrialEnded,
    DateTime? TrialStartedAtUtc,
    DateTime? TrialEndsAtUtc) {
    internal static AdminUserPremiumAccessModel Evaluate(AdminUserPremiumAccessReadModel snapshot, bool canAccess, bool hasAssignedRole, DateTime nowUtc) {
        bool roleIsEffective = canAccess && hasAssignedRole && (snapshot.RoleEndsAtUtc is null || snapshot.RoleEndsAtUtc > nowUtc);
        bool subscriptionGrantsAccess = BillingPremiumAccessPolicy.GrantsPremiumAccess(
            snapshot.SubscriptionStatus, snapshot.SubscriptionPeriodEndsAtUtc, nowUtc, snapshot.SubscriptionProvider);

        return new AdminUserPremiumAccessModel(
            canAccess && (subscriptionGrantsAccess || (roleIsEffective && snapshot.SubscriptionManagesRole)),
            snapshot.SubscriptionPeriodEndsAtUtc,
            roleIsEffective && !snapshot.SubscriptionManagesRole,
            snapshot.RoleEndsAtUtc,
            canAccess && snapshot.ManualGrantEndsAtUtc > nowUtc,
            snapshot.ManualGrantEndsAtUtc,
            canAccess && snapshot.TrialStartedAtUtc <= nowUtc && snapshot.TrialEndsAtUtc > nowUtc,
            snapshot.TrialEndsAtUtc <= nowUtc,
            snapshot.TrialStartedAtUtc,
            snapshot.TrialEndsAtUtc);
    }
}
