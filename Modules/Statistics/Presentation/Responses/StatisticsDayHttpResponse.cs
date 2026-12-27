namespace FoodDiary.Modules.Statistics.Presentation.Responses;

public sealed record StatisticsDayHttpResponse(
    DateOnly Date,
    double? CalorieGoal,
    double? ProteinGoal,
    double? FatGoal,
    double? CarbGoal,
    double? FiberGoal,
    double? WaterGoalMl,
    long? WaterMl,
    IReadOnlyList<long> WaterByTimeMl,
    IReadOnlyList<StatisticsMealHttpResponse> Meals);
