namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

// Days are one-based within the period, never database identifiers. ReferenceDays
// identifies the matching sample for subgroup and previous-week comparisons.
public sealed record AnalysisFact(string Id, string Kind, string Period, int[] Days, string Metric, double Value,
    string? Subject = null, double? Reference = null, double? Difference = null, int[]? ReferenceDays = null);
