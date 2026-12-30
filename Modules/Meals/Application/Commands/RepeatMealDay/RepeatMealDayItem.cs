namespace FoodDiary.Modules.Meals.Application.Commands.RepeatMealDay;

public sealed record RepeatMealDayItem(Guid MealId, string ExpectedRevision, double Servings, bool AllowDuplicate);
