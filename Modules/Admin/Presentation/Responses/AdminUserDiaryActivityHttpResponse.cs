namespace FoodDiary.Modules.Admin.Presentation.Responses;

public sealed record AdminUserDiaryActivityHttpResponse(int MealCount, int ActiveDayCount, DateTime? LastMealAddedAtUtc);
