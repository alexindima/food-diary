namespace FoodDiary.Modules.Meals.Service.Contracts.Models;

public sealed record RepeatedMealDayModel(string UndoToken, DateTime UndoUntilUtc, int Count);
