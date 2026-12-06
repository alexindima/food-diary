namespace FoodDiary.Modules.Admin.Contracts.Models;

public sealed record AdminRegistrationConversionModel(
    DateOnly From,
    DateOnly To,
    string TimeZoneId,
    DateTime FromUtc,
    DateTime ToUtcExclusive,
    DateTime ObservedAtUtc,
    bool IncludesCurrentDay,
    int RegistrationCount,
    int EmailConfirmedCount,
    int PayingUserCount,
    int TrialStartedCount,
    int ActiveManualPremiumCount,
    decimal? PaidConversionRate);
