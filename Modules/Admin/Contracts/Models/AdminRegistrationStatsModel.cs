namespace FoodDiary.Modules.Admin.Contracts.Models;

public sealed record AdminRegistrationStatsModel(
    DateOnly From,
    DateOnly To,
    string TimeZoneId,
    DateTime FromUtc,
    DateTime ToUtcExclusive,
    int RegistrationCount,
    bool IncludesCurrentDay);
