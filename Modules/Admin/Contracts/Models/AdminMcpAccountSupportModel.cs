namespace FoodDiary.Modules.Admin.Contracts.Models;

public sealed record AdminMcpAccountSupportModel(
    Guid UserId, string? Email, bool IsActive, bool IsEmailConfirmed, bool IsPremium, bool HasPremiumRoleAccess,
    bool HasSubscriptionAccess, string? SubscriptionProvider, string? SubscriptionStatus, DateTime? SubscriptionPeriodEndUtc,
    bool SubscriptionCancelsAtPeriodEnd, bool IsTrialActive, DateTime? TrialEndsAtUtc,
    bool IsManualPremiumActive, DateTime? ManualPremiumEndsAtUtc);
