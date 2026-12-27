namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

public sealed record AnalysisEvidence(AnalysisCoverageLevel Level, int LoggedDays, int ComparableDays,
    IReadOnlyList<AnalysisMetricCoverage> Metrics, IReadOnlyList<AnalysisFact> Facts) {
    public bool CanGenerate => Level is AnalysisCoverageLevel.Limited or AnalysisCoverageLevel.Full;
}
