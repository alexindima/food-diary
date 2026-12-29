using System.Text.Json.Serialization;

namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Requests;

public sealed record AssistantSettingsHttpRequest(
    [property: JsonRequired] long Revision,
    bool Accepted,
    int DiaryDays,
    bool IncludeGoals,
    bool MemoryEnabled,
    string InitiativeMode,
    string Language,
    string? NoticeVersion = null);
