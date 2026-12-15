namespace FoodDiary.Modules.Meals.Presentation.Contracts.Responses;

public sealed record MealHttpResponse(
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
    IReadOnlyList<MealItemHttpResponse> Items,
    IReadOnlyList<MealAiSessionHttpResponse> AiSessions) {
    public string? Revision { get; init; }
    public IReadOnlyList<string>? UnknownNutrients { get; init; }
}
