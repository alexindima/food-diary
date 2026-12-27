using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

namespace FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

public interface IWeeklyReportSource : IWriteCapability {
    Task<WeeklyReportJob?> PrepareAsync(Guid owner, Guid reportId, int attempt, CancellationToken cancellationToken);
    Task<bool> IsCurrentAsync(WeeklyReportJob job, bool beginTransfer, CancellationToken cancellationToken);
}
