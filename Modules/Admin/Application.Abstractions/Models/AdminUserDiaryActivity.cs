namespace FoodDiary.Modules.Admin.Application.Abstractions.Models;

public sealed record AdminUserDiaryActivity(int MealCount, int ActiveDayCount, DateTime? LastMealAddedAtUtc);
