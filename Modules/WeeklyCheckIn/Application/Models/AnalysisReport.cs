namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

public sealed record AnalysisReport(AnalysisSummary Period, int LoggedDays, int ComparableDays, bool Limited,
    bool DiaryChanged, string? Summary, IReadOnlyList<AnalysisAdvice> Strengths, IReadOnlyList<AnalysisAdvice> Observations,
    IReadOnlyList<AnalysisAdvice> Recommendations, AnalysisAdvice? Focus, IReadOnlyList<AnalysisComparison> Comparisons) {
    public AnalysisQuality? Quality { get; init; }
    public AnalysisBodyTrend? BodyTrend { get; init; }
}
