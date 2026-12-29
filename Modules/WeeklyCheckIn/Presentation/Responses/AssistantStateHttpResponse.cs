using FoodDiary.Modules.WeeklyCheckIn.Presentation.Requests;

namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

public sealed record AssistantStateHttpResponse(
    bool Enabled,
    bool CanChat,
    long Revision,
    AssistantSettingsHttpRequest Settings,
    int Remaining,
    int DailyRemaining,
    DateTime ResetsAtUtc,
    IReadOnlyList<AssistantMessageHttpResponse> Messages,
    IReadOnlyList<AssistantMemoryHttpResponse> Memories,
    AssistantExperimentHttpResponse? Experiment,
    string? Initiative,
    bool DiaryEnabled,
    bool MemoryEnabled,
    bool InitiativesEnabled,
    bool ActionsEnabled);
