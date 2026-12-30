namespace FoodDiary.Modules.Meals.Application.Commands.RepeatMealDay;

public sealed record RepeatMealDayVersion(Guid MealId, string ExpectedRevision);
