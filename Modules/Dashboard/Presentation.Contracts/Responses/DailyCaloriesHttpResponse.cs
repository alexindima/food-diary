namespace FoodDiary.Modules.Dashboard.Presentation.Contracts.Responses;

public sealed record DailyCaloriesHttpResponse(
    DateTime Date,
    double Calories,
    double Proteins,
    double Fats,
    double Carbs,
    double Fiber,
    double? CalorieGoal = null,
    double? ProteinGoal = null,
    double? FatGoal = null,
    double? CarbGoal = null,
    double? FiberGoal = null,
    bool HasMeals = false,
    DateOnly CalendarDate = default,
    bool HasIncompleteCaloriesOrMacros = false);
