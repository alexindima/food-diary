using FoodDiary.Modules.Meals.Contracts.Models;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

public sealed record AnalysisEntry(TimeOnly Time, string? Type, AnalysisNutrients Totals, IReadOnlyList<AnalysisFood> Foods);
