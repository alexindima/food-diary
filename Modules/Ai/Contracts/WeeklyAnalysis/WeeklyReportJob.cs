namespace FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

public sealed record WeeklyReportJob(Guid Owner, Guid ReportId, DateTime StartUtc, DateTime EndUtc,
    bool Trial, int Attempt, string DataVersion, WeeklyReportVersion Version, WeeklyDiary Diary);
