namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Models;

public sealed record AttentionSignalDailyCaloriesReadModel(DateTime Date, double Calories, double? Target, bool IsComplete = true);
