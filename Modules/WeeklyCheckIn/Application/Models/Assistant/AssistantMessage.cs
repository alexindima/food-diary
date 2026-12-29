namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;

public sealed record AssistantMessage(
    Guid Id,
    string Role,
    string Text,
    DateTime CreatedAtUtc,
    int DiaryDays,
    string? SuggestedMemory,
    string? SuggestedExperiment,
    AssistantAction? Action,
    string? SuggestedReply = null);
