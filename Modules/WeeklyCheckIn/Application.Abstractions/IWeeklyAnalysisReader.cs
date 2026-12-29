using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;

public interface IWeeklyAnalysisReader {
    Task<IReadOnlyList<AnalysisMonitoringRow>> MonitoringAsync(DateTime nowUtc, CancellationToken cancellationToken);
    Task<AnalysisReadRow?> FindReportAsync(UserId owner, Guid id, CancellationToken cancellationToken);
    Task<AnalysisReadRow?> ForWeekAsync(UserId owner, DateOnly monday, CancellationToken cancellationToken);
    Task<bool> HasReservationAsync(UserId owner, DateOnly monday, DateTime? overlappingTrialStartUtc, CancellationToken cancellationToken);
    Task<AnalysisReadRow?> LatestTrialAsync(UserId owner, CancellationToken cancellationToken);
    Task<IReadOnlyList<AnalysisReadRow>> HistoryAsync(UserId owner, DateOnly? before, CancellationToken cancellationToken);
}
