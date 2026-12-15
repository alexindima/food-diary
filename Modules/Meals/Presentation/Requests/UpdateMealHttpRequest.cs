using System.Text.Json.Serialization;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.Meals.Presentation.Requests;

public sealed record UpdateMealHttpRequest(
    [property: JsonRequired]
    [RecordedDate] DateTime Date,
    string? MealType,
    string? Comment,
    string? ImageUrl,
    Guid? ImageAssetId,
    IReadOnlyList<MealItemHttpRequest>? Items,
    IReadOnlyList<MealAiSessionHttpRequest>? AiSessions = null,
    bool IsNutritionAutoCalculated = true,
    double? ManualCalories = null,
    double? ManualProteins = null,
    double? ManualFats = null,
    double? ManualCarbs = null,
    double? ManualFiber = null,
    double? ManualAlcohol = null,
    int PreMealSatietyLevel = 0,
    int PostMealSatietyLevel = 0);
