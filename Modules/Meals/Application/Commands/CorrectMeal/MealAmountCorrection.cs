namespace FoodDiary.Modules.Meals.Application.Commands.CorrectMeal;

public sealed record MealAmountCorrection(Guid ItemId, bool IsEstimate, double ExpectedAmount, double Amount);
