namespace FoodDiary.Modules.Users.Contracts.Models;

public sealed record UserPrivacyStateModel(string NoticeVersion, DateTime? HealthAcceptedAtUtc, DateTime? AiAcceptedAtUtc, DateTime? MarketingAcceptedAtUtc, DateTime? HealthDeclinedAtUtc = null,
    DateTime? WeeklyAnalysisAcceptedAtUtc = null, string? WeeklyAnalysisNoticeVersion = null) {
    public bool WeeklyAnalysisAvailable { get; init; }
    public bool WeeklyAnalysisPushAvailable { get; init; }
}
