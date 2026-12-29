namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

public sealed record AnalysisQuality(IReadOnlyList<AnalysisAdvice> Ideas, IReadOnlyList<AnalysisNutrient> Nutrients);
