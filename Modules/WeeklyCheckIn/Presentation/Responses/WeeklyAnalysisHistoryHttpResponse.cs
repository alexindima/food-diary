namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

public sealed record WeeklyAnalysisHistoryHttpResponse(WeeklyAnalysisSummaryHttpResponse? Selected, WeeklyAnalysisSummaryHttpResponse? Trial, int? TrialLoggedDays,
    IReadOnlyList<WeeklyAnalysisSummaryHttpResponse> Weeks, DateOnly? NextBefore) {
    public string Availability { get; init; } = "disabled";
    public bool ExpectingReport { get; init; }
}
