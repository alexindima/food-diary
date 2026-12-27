namespace FoodDiary.Modules.Meals.Contracts.Models;

public sealed record AnalysisMeal(DateTime AtUtc, string? Type, AnalysisNutrients Totals, IReadOnlyList<AnalysisFood> Foods);
