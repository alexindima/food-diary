namespace FoodDiary.Modules.Tdee.Presentation.Contracts.Responses;

/// <summary>Aligned local calendar days, oldest first, including EndDate.</summary>
public sealed record TdeeTrackingHttpResponse(
    DateOnly EndDate,
    IReadOnlyList<bool> NutritionDays,
    IReadOnlyList<int> WeightCounts,
    int RequiredNutritionDays,
    int RequiredWeightEntries,
    int RequiredWeightSpanDays);
