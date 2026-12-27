namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

public sealed record WeeklyAnalysisComparisonHttpResponse(string Metric, double Recorded, double Goal, int Days);
