namespace FoodDiary.Modules.Dashboard.Contracts.Models;

public sealed record DashboardComparisonDayModel(
    DateOnly CalendarDate,
    double Calories,
    bool HasMeals,
    bool HasIncompleteCaloriesOrMacros = false);
