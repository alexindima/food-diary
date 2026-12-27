namespace FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

public interface IWeeklyReportGenerator {
    Task<WeeklyReportOutcome> GenerateAsync(Guid owner, Guid reportId, CancellationToken cancellationToken);
}
