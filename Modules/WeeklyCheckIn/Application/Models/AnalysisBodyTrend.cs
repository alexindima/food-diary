namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

/// <summary>Owner-only context calculated at read time, separate from the saved nutrition analysis.</summary>
public sealed record AnalysisBodyTrend(DateOnly LocalStart, DateOnly LocalEnd, AnalysisBodyMetric? Weight, AnalysisBodyMetric? Waist);
