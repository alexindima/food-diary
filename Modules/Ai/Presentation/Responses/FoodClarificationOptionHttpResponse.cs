namespace FoodDiary.Modules.Ai.Presentation.Responses;

public sealed record FoodClarificationOptionHttpResponse(
    string Action,
    string Label,
    string NameEn,
    string NameLocal,
    decimal Amount,
    string Unit,
    FoodNutritionItemHttpResponse? Nutrition = null);
