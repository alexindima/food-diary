namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

public sealed record AssistantExperimentHttpResponse(string Text, DateOnly DueDate, string? Feedback);
