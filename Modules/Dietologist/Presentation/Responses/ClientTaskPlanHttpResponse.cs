namespace FoodDiary.Modules.Dietologist.Presentation.Responses;

public sealed record ClientTaskPlanHttpResponse(
    ClientTaskHttpResponse? Nearest,
    bool HasTasks,
    IReadOnlyList<ClientTaskHttpResponse> Undated,
    IReadOnlyList<ClientTaskHttpResponse> Scheduled);
