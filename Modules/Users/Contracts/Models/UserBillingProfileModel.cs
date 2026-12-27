using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Models;

public sealed record UserBillingProfileModel(
    UserId UserId,
    string? Email,
    bool IsActive,
    bool IsDeleted,
    bool HasPaidPremium,
    DateTime? PremiumTrialStartedAtUtc,
    DateTime? PremiumTrialEndsAtUtc,
    bool IsEmailConfirmed = false,
    string? Language = null,
    string? TimeZoneId = null,
    long? TelegramUserId = null,
    DateTime? ManualPremiumEndsAtUtc = null,
    bool PremiumTrialRestrictedByTelegram = false,
    bool HasVerifiedTelegramLink = false,
    DateTime? PremiumAccessEndsAtUtc = null) {
    public bool HasUsedPremiumTrial => PremiumTrialStartedAtUtc.HasValue || PremiumTrialEndsAtUtc.HasValue || PremiumTrialRestrictedByTelegram;
}
