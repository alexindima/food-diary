namespace FoodDiary.Modules.Admin.Presentation.Responses;

public sealed record AdminUserPremiumAccessHttpResponse(
    bool HasSubscriptionAccess,
    DateTime? SubscriptionPeriodEndsAtUtc,
    bool HasRoleAccess,
    DateTime? RoleEndsAtUtc,
    bool HasManualAccess,
    DateTime? ManualGrantEndsAtUtc,
    bool HasTrialAccess,
    bool HasTrialEnded,
    DateTime? TrialStartedAtUtc,
    DateTime? TrialEndsAtUtc);
