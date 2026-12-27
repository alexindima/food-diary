namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

// The AI adapter receives this allowlist only. Never pass the account, raw previous
// diary, database entities, preparation timestamp or version digest to the model.
public sealed record AnalysisInput(string Locale, string Period, IReadOnlyList<AnalysisDay> Days, AnalysisEvidence Evidence);
