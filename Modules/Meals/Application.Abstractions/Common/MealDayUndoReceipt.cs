namespace FoodDiary.Modules.Meals.Application.Abstractions.Common;

public sealed record MealDayUndoReceipt(DateTime ExpiresUtc, IReadOnlyList<MealDayUndoEntry> Entries);
