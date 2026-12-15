using System.Diagnostics.CodeAnalysis;

namespace FoodDiary.Modules.Meals.Service.Contracts.Models;

[ExcludeFromCodeCoverage]
public sealed record MealModel(
    Guid Id,
    DateTime Date,
    string? MealType,
    string? Comment,
    string? ImageUrl,
    Guid? ImageAssetId,
    double TotalCalories,
    double TotalProteins,
    double TotalFats,
    double TotalCarbs,
    double TotalFiber,
    double TotalAlcohol,
    bool IsNutritionAutoCalculated,
    double? ManualCalories,
    double? ManualProteins,
    double? ManualFats,
    double? ManualCarbs,
    double? ManualFiber,
    double? ManualAlcohol,
    int PreMealSatietyLevel,
    int PostMealSatietyLevel,
    int QualityScore,
    string QualityGrade,
    bool IsFavorite,
    Guid? FavoriteMealId,
    IReadOnlyList<MealItemModel> Items,
    IReadOnlyList<MealAiSessionModel> AiSessions) {
    public string? Revision { get; init; }
    public IReadOnlyList<string>? UnknownNutrients {
        get {
            if (!IsNutritionAutoCalculated || !Items.Any(item => item.UnknownNutrients is { Count: > 0 })) {
                return null;
            }
            return [.. Items.SelectMany(item => item.UnknownNutrients ?? []).Distinct(StringComparer.Ordinal)];
        }
    }
}
