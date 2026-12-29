namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

/// <summary>Change compares the last and first measured weeks. Target is the goal at report close.</summary>
public sealed record WeeklyAnalysisBodyMetricHttpResponse(double LatestValue, DateOnly LatestDate, int Samples,
    DateOnly FirstWeekStart, DateOnly LastWeekStart, double FirstWeekAverage, double LastWeekAverage,
    int FirstWeekSamples, int LastWeekSamples, double? Change, double? Target);
