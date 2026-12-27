namespace FoodDiary.Modules.Users.Contracts.Common;

public sealed record UserAnalysisAccess(Guid ConsentId, DateTime AcceptedAtUtc, string NoticeVersion,
    string Language, string? TimeZoneId, DateTime? TrialStartUtc, DateTime? TrialEndUtc);
