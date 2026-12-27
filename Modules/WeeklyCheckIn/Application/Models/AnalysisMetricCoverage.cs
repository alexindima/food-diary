namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

public sealed record AnalysisMetricCoverage(string Metric, int KnownDays, int ComparableDays,
    int WithinGoalDays, double TolerancePercent);
