using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Meals.Service.Contracts.Models;

[method: JsonConstructor]
public sealed record MealAiSessionModel(
    Guid Id,
    Guid MealId,
    Guid? ImageAssetId,
    string? ImageUrl,
    string Source,
    string Status,
    DateTime RecognizedAtUtc,
    string? Notes,
    IReadOnlyList<MealAiItemModel> Items) {
    public MealAiSessionModel(
        Guid id,
        Guid mealId,
        Guid? imageAssetId,
        string? imageUrl,
        string source,
        DateTime recognizedAtUtc,
        string? notes,
        IReadOnlyList<MealAiItemModel> items)
        : this(id, mealId, imageAssetId, imageUrl, source, "Reviewed", recognizedAtUtc, notes, items) {
    }
}
