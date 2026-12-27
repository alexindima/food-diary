namespace FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

public interface IWeeklyReportVersions {
    Task<WeeklyReportVersion> CurrentAsync(CancellationToken cancellationToken);
}
