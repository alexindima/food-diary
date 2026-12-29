namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;

public sealed record AssistantState(
    bool Enabled,
    bool CanChat,
    long Revision,
    AssistantSettings Settings,
    int Remaining,
    int DailyRemaining,
    DateTime ResetsAtUtc,
    IReadOnlyList<AssistantMessage> Messages,
    IReadOnlyList<AssistantMemory> Memories,
    AssistantExperiment? Experiment,
    string? Initiative,
    bool DiaryEnabled,
    bool MemoryEnabled,
    bool InitiativesEnabled,
    bool ActionsEnabled);
