namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

public sealed record WeeklyAnalysisAdviceHttpResponse(string Title, string? Description, string[]? SuggestedFoods, int? TargetDays);
