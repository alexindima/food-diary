namespace FoodDiary.Modules.Statistics.Application.Models;

public sealed record StatisticsDayModel(
    DateOnly Date,
    double? CalorieGoal,
    double? ProteinGoal,
    double? FatGoal,
    double? CarbGoal,
    double? FiberGoal,
    double? WaterGoalMl,
    long? WaterMl,
    IReadOnlyList<long> WaterByTimeMl,
    IReadOnlyList<StatisticsMealModel> Meals);
