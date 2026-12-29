namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

public sealed record WeeklyAnalysisNutrientHttpResponse(string Metric, double Average, double Reference, int Days);
