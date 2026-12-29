namespace FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

public sealed record WeeklyReportVersion(string Prompt, string Schema, string Model) {
    public const string QualitySchema = "weekly-v3";
    public const string PreviousSchema = "weekly-v2";
}
