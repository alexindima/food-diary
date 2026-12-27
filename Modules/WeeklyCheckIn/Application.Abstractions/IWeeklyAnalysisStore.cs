using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;

public interface IWeeklyAnalysisStore : IWriteCapability {
    Task<T> ExecuteAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken);
    Task<WeeklyNutritionAnalysis?> FindWeekAsync(UserId owner, DateOnly monday, CancellationToken cancellationToken);
    Task<WeeklyNutritionAnalysis?> FindTrialAsync(UserId owner, DateTime startUtc, CancellationToken cancellationToken);
    Task<WeeklyNutritionAnalysis?> FindAsync(UserId owner, Guid reportId, CancellationToken cancellationToken);
    Task<IReadOnlySet<(UserId Owner, DateTime? Trial)>> ReservedAsync(UserId[] owners, DateOnly? monday, CancellationToken cancellationToken);
    Task<AnalysisClaim?> ClaimAsync(DateTime nowUtc, CancellationToken cancellationToken);
    Task<IReadOnlyList<AnalysisClaim>> ExpiredAsync(DateTime nowUtc, CancellationToken cancellationToken);
    Task<IReadOnlyList<(UserId Owner, Guid ReportId, DateTime Due)>> NotificationsDueAsync(DateTime nowUtc, DateTime? afterUtc, Guid afterId, CancellationToken cancellationToken);
    void Add(WeeklyNutritionAnalysis report);
}
