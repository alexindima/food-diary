namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

public sealed record PreparedAnalysis(string DataVersion, DateTime CutoffUtc, AnalysisEvidence Evidence, AnalysisInput? Input);
