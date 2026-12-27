namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

public sealed record AnalysisAdvice(string Title, string? Description, string[]? SuggestedFoods, int? TargetDays);
