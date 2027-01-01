namespace FoodDiary.Modules.Ai.Contracts.Models;

public sealed record FoodClarificationModel(
    int ItemIndex,
    string Question,
    IReadOnlyList<FoodClarificationOptionModel> Options);
