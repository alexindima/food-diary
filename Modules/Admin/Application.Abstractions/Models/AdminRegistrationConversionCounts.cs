namespace FoodDiary.Modules.Admin.Application.Abstractions.Models;

public sealed record AdminRegistrationConversionCounts(
    int RegistrationCount,
    int EmailConfirmedCount,
    int PayingUserCount,
    int TrialStartedCount,
    int ActiveManualPremiumCount);
