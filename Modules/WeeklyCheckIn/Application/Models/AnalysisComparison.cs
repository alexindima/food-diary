namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

public sealed record AnalysisComparison(string Metric, double Recorded, double Goal, int Days);
