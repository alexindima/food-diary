namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

// Previous entries are confined to the calculation. Only comparable aggregate facts can leave it.
internal sealed record AnalysisSnapshot(DateTime CutoffUtc, IReadOnlyList<AnalysisDay> Days, IReadOnlyList<AnalysisDay> Previous);
