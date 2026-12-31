namespace FoodDiary.Modules.Dashboard.Contracts.Models;

public sealed record DailyCaloriesModel(
    DateTime Date,
    double Calories,
    double Proteins = 0,
    double Fats = 0,
    double Carbs = 0,
    double Fiber = 0,
    double? CalorieGoal = null,
    double? ProteinGoal = null,
    double? FatGoal = null,
    double? CarbGoal = null,
    double? FiberGoal = null,
    bool HasMeals = false,
    DateOnly CalendarDate = default,
    bool HasIncompleteCaloriesOrMacros = false);
