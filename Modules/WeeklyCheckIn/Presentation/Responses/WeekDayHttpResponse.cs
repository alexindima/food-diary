namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

public sealed record WeekDayHttpResponse(
    DateOnly Date,
    int MealCount,
    double Calories,
    double BreakfastCalories,
    double LunchCalories,
    double DinnerCalories,
    double SnackCalories,
    double OtherCalories);
