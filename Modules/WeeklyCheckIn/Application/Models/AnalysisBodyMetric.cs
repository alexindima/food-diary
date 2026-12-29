namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

public sealed record AnalysisBodyMetric(double LatestValue, DateOnly LatestDate, int Samples,
    DateOnly FirstWeekStart, DateOnly LastWeekStart, double FirstWeekAverage, double LastWeekAverage,
    int FirstWeekSamples, int LastWeekSamples, double? Change, double? Target);
