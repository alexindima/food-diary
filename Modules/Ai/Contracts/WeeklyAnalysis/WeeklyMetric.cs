namespace FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

public sealed record WeeklyMetric(string Metric, int KnownDays, int ComparableDays, int WithinGoalDays, double TolerancePercent);
