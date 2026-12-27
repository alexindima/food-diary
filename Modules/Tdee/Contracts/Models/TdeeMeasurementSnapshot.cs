namespace FoodDiary.Modules.Tdee.Contracts.Models;

/// <summary>
/// A caller may supply measurements from the same authorized read snapshot.
/// Weight samples are chronological. An earlier latest measurement is used only for profile fallback.
/// Null means that this section was not read by the caller.
/// </summary>
public sealed record TdeeMeasurementSnapshot(
    Guid UserId,
    DateOnly EndDate,
    IReadOnlyList<TdeeWeightSample>? Weights,
    double? ExerciseCalories) {
    // Both endpoints count. A 28-day span covers 29 calendar dates.
    public const int AnalysisPeriodDays = 28;
}
