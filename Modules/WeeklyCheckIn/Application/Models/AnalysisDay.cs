using FoodDiary.Modules.Meals.Contracts.Models;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

public sealed record AnalysisDay(int Number, DateOnly Date, bool Partial, AnalysisNutrients? Goal,
    AnalysisNutrients? Recorded, IReadOnlyList<AnalysisEntry> Meals);
