namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Models;

public sealed record AttentionSignalMetricsReadModel(
    Guid ClientUserId,
    DateTime? LastMealAtUtc,
    IReadOnlyList<AttentionSignalDailyCaloriesReadModel> DailyCalories,
    IReadOnlyList<AttentionSignalWeightPointReadModel> WeightPoints);
