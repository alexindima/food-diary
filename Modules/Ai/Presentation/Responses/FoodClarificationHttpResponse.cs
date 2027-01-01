namespace FoodDiary.Modules.Ai.Presentation.Responses;

public sealed record FoodClarificationHttpResponse(
    int ItemIndex,
    string Question,
    IReadOnlyList<FoodClarificationOptionHttpResponse> Options);
