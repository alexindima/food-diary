namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

public sealed record WeekDayModel(
    DateOnly Date,
    int MealCount,
    double Calories,
    double BreakfastCalories,
    double LunchCalories,
    double DinnerCalories,
    double SnackCalories,
    double OtherCalories) {
    public bool HasMeals => MealCount > 0 || Calories > 0;
}
