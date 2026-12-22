namespace FoodDiary.Modules.Tdee.Contracts.Models;

/// <summary>Aligned local calendar days, oldest first, including EndDate.</summary>
public sealed record TdeeTrackingModel(
    DateOnly EndDate,
    IReadOnlyList<bool> NutritionDays,
    IReadOnlyList<int> WeightCounts,
    int RequiredNutritionDays,
    int RequiredWeightEntries,
    int RequiredWeightSpanDays);
