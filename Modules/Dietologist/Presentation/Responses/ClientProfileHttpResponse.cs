namespace FoodDiary.Modules.Dietologist.Presentation.Responses;

public sealed record ClientProfileHttpResponse(
    ClientSummaryHttpResponse Client,
    string? TimeZoneId,
    DateOnly CalendarToday,
    IReadOnlyList<AttentionSignalHttpResponse> Signals,
    int OpenTaskCount,
    int CompletedTaskCount);
