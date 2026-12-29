namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;

public sealed record AssistantSettings(
    long Revision,
    bool Accepted,
    int DiaryDays,
    bool IncludeGoals,
    bool MemoryEnabled,
    string InitiativeMode,
    string Language);
