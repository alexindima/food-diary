namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Models;

public sealed record ClientTaskMealReadModel(DateTime DateUtc, string? MealType, bool HasPhoto);
