namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

public sealed record AnalysisNutrient(string Metric, double Average, double Reference, int Days);
