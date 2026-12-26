namespace FoodDiary.Modules.Users.Contracts.Models;

public sealed record UserDiaryGoalsModel(double? EffectiveWaterGoal, IReadOnlyDictionary<DateOnly, double?> CalorieTargets);
