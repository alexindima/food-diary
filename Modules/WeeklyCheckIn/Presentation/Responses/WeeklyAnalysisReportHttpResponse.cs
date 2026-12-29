namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

public sealed record WeeklyAnalysisReportHttpResponse(WeeklyAnalysisSummaryHttpResponse Period, int LoggedDays, int ComparableDays, bool Limited,
    bool DiaryChanged, string? Summary, IReadOnlyList<WeeklyAnalysisAdviceHttpResponse> Strengths, IReadOnlyList<WeeklyAnalysisAdviceHttpResponse> Observations,
    IReadOnlyList<WeeklyAnalysisAdviceHttpResponse> Recommendations, WeeklyAnalysisAdviceHttpResponse? Focus, IReadOnlyList<WeeklyAnalysisComparisonHttpResponse> Comparisons) {
    public WeeklyAnalysisQualityHttpResponse? Quality { get; init; }
    public WeeklyAnalysisBodyTrendHttpResponse? BodyTrend { get; init; }
}
