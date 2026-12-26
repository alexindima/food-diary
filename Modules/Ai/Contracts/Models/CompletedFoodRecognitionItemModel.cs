namespace FoodDiary.Modules.Ai.Contracts.Models;

/// <summary>Nutrition determines the item and quantity. Matched labels retain their original vision order.</summary>
public sealed record CompletedFoodRecognitionItemModel(
    FoodNutritionItemModel Nutrition,
    IReadOnlyList<string> LocalNameCandidates);
