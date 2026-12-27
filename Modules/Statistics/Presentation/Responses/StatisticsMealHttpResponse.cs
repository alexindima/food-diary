namespace FoodDiary.Modules.Statistics.Presentation.Responses;

public sealed record StatisticsMealHttpResponse(
    string Type, int MealCount, double Calories, double Proteins, double Fats, double Carbs, double Fiber);
