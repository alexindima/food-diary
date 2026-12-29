namespace FoodDiary.Modules.Users.Contracts.Common;

public sealed record UserAssistantAccess(string? TimeZoneId, DateTime? AiAcceptedAt, DateTime? HealthAcceptedAt,
    bool Premium, DateTime? TrialStartUtc, DateTime? TrialEndUtc, string? Language) {
    public bool Eligible(DateTime now) => AiAcceptedAt.HasValue && HealthAcceptedAt.HasValue &&
        (Premium || (TrialStartUtc <= now && TrialEndUtc > now));
}
