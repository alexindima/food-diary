namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

public sealed record AnalysisHistory(AnalysisSummary? Selected, AnalysisSummary? Trial, int? TrialLoggedDays,
    IReadOnlyList<AnalysisSummary> Weeks, DateOnly? NextBefore, string Availability) {
    public bool ExpectingReport { get; init; }
}
