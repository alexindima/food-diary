namespace FoodDiary.Modules.Users.Presentation.Contracts.Responses;

public sealed record UserPrivacyHttpResponse(string NoticeVersion, DateTime? HealthAcceptedAtUtc, DateTime? AiAcceptedAtUtc, DateTime? MarketingAcceptedAtUtc, DateTime? HealthDeclinedAtUtc,
    DateTime? WeeklyAnalysisAcceptedAtUtc = null, string? WeeklyAnalysisNoticeVersion = null) {
    public bool WeeklyAnalysisAvailable { get; init; }
    public bool WeeklyAnalysisPushAvailable { get; init; }
}
