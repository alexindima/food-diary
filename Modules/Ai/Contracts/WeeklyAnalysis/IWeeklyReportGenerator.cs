namespace FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

public interface IWeeklyReportGenerator {
    Task<bool> WasReleasedAsync(Guid owner, Guid reportId, int attempt, CancellationToken cancellationToken);
    Task<WeeklyReportOutcome> GenerateAsync(Guid owner, Guid reportId, int attempt, CancellationToken cancellationToken);
}
