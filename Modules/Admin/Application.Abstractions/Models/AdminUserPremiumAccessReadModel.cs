namespace FoodDiary.Modules.Admin.Application.Abstractions.Models;

public sealed record AdminUserPremiumAccessReadModel(
    DateTime? TrialStartedAtUtc,
    DateTime? TrialEndsAtUtc,
    DateTime? ManualGrantEndsAtUtc,
    DateTime? RoleEndsAtUtc,
    DateTime? SubscriptionPeriodEndsAtUtc,
    string? SubscriptionProvider,
    string? SubscriptionStatus,
    bool SubscriptionManagesRole);
