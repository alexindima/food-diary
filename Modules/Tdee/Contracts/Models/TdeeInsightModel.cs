namespace FoodDiary.Modules.Tdee.Contracts.Models;

public sealed record TdeeInsightModel(
    double? EstimatedTdee,
    double? AdaptiveTdee,
    double? Bmr,
    double? SuggestedCalorieTarget,
    double? CurrentCalorieTarget,
    double? WeightTrendPerWeek,
    TdeeConfidence Confidence,
    int DataDaysUsed,
    string? GoalAdjustmentHint,
    string GoalsRevision = "",
    TdeeTrackingModel? Tracking = null);
