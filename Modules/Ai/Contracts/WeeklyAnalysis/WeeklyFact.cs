namespace FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

public sealed record WeeklyFact(string Id, string Kind, string Period, int[] Days, string Metric, double Value,
    string? Subject = null, double? Reference = null, double? Difference = null, int[]? ReferenceDays = null);
