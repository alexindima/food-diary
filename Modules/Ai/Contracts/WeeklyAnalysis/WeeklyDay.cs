namespace FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

public sealed record WeeklyDay(int Number, DayOfWeek Weekday, bool Partial, double?[]? Target, double?[]? Recorded,
    IReadOnlyList<WeeklyMeal> Meals);
