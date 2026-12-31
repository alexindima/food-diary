namespace FoodDiary.Modules.Dashboard.Presentation.Contracts.Responses;

public sealed record DashboardComparisonDayHttpResponse(
    DateOnly CalendarDate,
    double Calories,
    bool HasMeals,
    bool HasIncompleteCaloriesOrMacros = false);
