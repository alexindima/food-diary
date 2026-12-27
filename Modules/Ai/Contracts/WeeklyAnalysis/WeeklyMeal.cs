namespace FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

public sealed record WeeklyMeal(TimeOnly Time, string? Type, double?[] Totals, IReadOnlyList<WeeklyFood> Foods);
