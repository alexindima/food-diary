namespace FoodDiary.Modules.Users.Contracts.Common;

public sealed record AnalysisCoverage(DateTime FromUtc, DateTime? UntilUtc, string? TimeZoneId,
    DateTime? TrialStartUtc, bool HasPremiumRole, DateTime? PremiumEndsAtUtc, DateTime? ManualEndsAtUtc);
