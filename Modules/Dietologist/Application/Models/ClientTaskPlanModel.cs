namespace FoodDiary.Modules.Dietologist.Application.Models;

public sealed record ClientTaskPlanModel(
    ClientTaskModel? Nearest,
    bool HasTasks,
    IReadOnlyList<ClientTaskModel> Undated,
    IReadOnlyList<ClientTaskModel> Scheduled);
