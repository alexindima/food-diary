namespace FoodDiary.Modules.Statistics.Application.Models;

public sealed record StatisticsMealModel(
    string Type, int MealCount, double Calories, double Proteins, double Fats, double Carbs, double Fiber);
