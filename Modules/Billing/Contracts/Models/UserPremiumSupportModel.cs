namespace FoodDiary.Modules.Billing.Contracts.Models;

public sealed record UserPremiumSupportModel(
    bool IsEmailConfirmed,
    bool IsPremium,
    bool HasPremiumRoleAccess,
    bool HasSubscriptionAccess,
    string? SubscriptionProvider,
    string? SubscriptionStatus,
    DateTime? SubscriptionPeriodEndUtc,
    bool SubscriptionCancelsAtPeriodEnd,
    bool IsTrialActive,
    DateTime? TrialEndsAtUtc,
    bool IsManualPremiumActive,
    DateTime? ManualPremiumEndsAtUtc);
