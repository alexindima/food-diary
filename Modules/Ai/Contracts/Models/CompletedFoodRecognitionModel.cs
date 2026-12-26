namespace FoodDiary.Modules.Ai.Contracts.Models;

public sealed record CompletedFoodRecognitionModel(
    Guid Id,
    Guid UserId,
    Guid ImageAssetId,
    string? Description,
    DateTime UpdatedOnUtc,
    IReadOnlyList<CompletedFoodRecognitionItemModel> Items);
