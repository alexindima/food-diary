using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.WeeklyCheckIn.Infrastructure.Persistence;

internal sealed class WeeklyAnalysisStore(WeeklyCheckInDbContext context, IModuleTransactionCoordinator coordinator)
    : IWeeklyAnalysisStore {
    public Task<T> ExecuteAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken) =>
        coordinator.ExecuteAsync(async (transaction, token) => {
            await context.Database.UseTransactionAsync(transaction, token);
            return await operation(token);
        }, cancellationToken);

    public Task<WeeklyNutritionAnalysis?> FindWeekAsync(UserId owner, DateOnly monday, CancellationToken cancellationToken) =>
        context.Reports.AsNoTracking().SingleOrDefaultAsync(report => report.UserId == owner &&
            report.Basis != AnalysisBasis.Trial && report.LocalStart == monday, cancellationToken);

    public Task<WeeklyNutritionAnalysis?> FindTrialAsync(UserId owner, DateTime startUtc, CancellationToken cancellationToken) =>
        context.Reports.AsNoTracking().SingleOrDefaultAsync(report => report.UserId == owner &&
            report.Basis == AnalysisBasis.Trial && report.StartUtc == startUtc, cancellationToken);

    public Task<WeeklyNutritionAnalysis?> FindAsync(UserId owner, Guid reportId, CancellationToken cancellationToken) =>
        context.Reports.SingleOrDefaultAsync(report => report.UserId == owner && report.Id == reportId, cancellationToken);

    public async Task<IReadOnlySet<(UserId Owner, DateTime? Trial)>> ReservedAsync(
        UserId[] owners, DateOnly? monday, CancellationToken cancellationToken) {
        var rows = await context.Reports.AsNoTracking().Where(report => Enumerable.Contains(owners, report.UserId) &&
                (monday == null ? report.Basis == AnalysisBasis.Trial : report.Basis != AnalysisBasis.Trial && report.LocalStart == monday))
            .Select(report => new { report.UserId, report.StartUtc }).ToListAsync(cancellationToken);
        return rows.Select(row => (row.UserId, monday.HasValue ? (DateTime?)null : row.StartUtc)).ToHashSet();
    }

    public void Add(WeeklyNutritionAnalysis report) => context.Reports.Add(report);
}
