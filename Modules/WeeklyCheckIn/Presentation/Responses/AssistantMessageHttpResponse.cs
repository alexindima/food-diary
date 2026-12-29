namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

public sealed record AssistantMessageHttpResponse(
    Guid Id,
    string Role,
    string Text,
    DateTime CreatedAtUtc,
    int DiaryDays,
    string? SuggestedMemory,
    string? SuggestedExperiment,
    AssistantActionHttpResponse? Action,
    string? SuggestedReply = null);
