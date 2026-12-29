namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

public sealed record AssistantPlanMealHttpResponse(int Day, string MealType, string Title, int Servings);
