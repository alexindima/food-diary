namespace FoodDiary.Modules.Ai.Contracts.Models;

public sealed record FoodClarificationOptionModel(
    string Action,
    string Label,
    string NameEn,
    string NameLocal,
    decimal Amount,
    string Unit,
    FoodNutritionItemModel? Nutrition = null);
