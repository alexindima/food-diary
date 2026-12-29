using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.WeeklyCheckIn.Infrastructure.Persistence;

internal sealed class WeeklyAnalysisStore(WeeklyCheckInDbContext context, IModuleTransactionCoordinator coordinator,
    WeeklyAnalysisOptions options)
    : IWeeklyAnalysisStore, IWeeklyAnalysisReader {
    private IQueryable<WeeklyNutritionAnalysis> Visible(UserId owner) =>
        context.Reports.AsNoTracking()
            .Where(row => row.UserId == owner && row.Status != AnalysisStatus.Cancelled);

    private static IQueryable<AnalysisReadRow> Project(IQueryable<WeeklyNutritionAnalysis> rows, bool detail = false) =>
        rows.Select(row => new AnalysisReadRow(row.Id, row.Basis == AnalysisBasis.Trial, row.Status, row.LocalStart,
                row.StartUtc, row.EndUtc, row.TimeZoneId, row.ViewedAtUtc, row.TrialReportId, detail ? row.DataVersion : null,
                row.Language, detail || row.Basis == AnalysisBasis.Trial || row.Status == AnalysisStatus.InsufficientData ? row.FactsJson : null,
                detail && row.Status == AnalysisStatus.Completed ? row.VerifiedResultJson : null, row.FailureCode == "input_changed") {
            InputLimit = row.FailureCode == "input_limit",
        });

    public async Task<IReadOnlyList<AnalysisMonitoringRow>> MonitoringAsync(DateTime nowUtc, CancellationToken cancellationToken) {
        const int maximum = 10000;
        DateTime since = nowUtc.AddHours(-48);
        // One bounded snapshot, including older outstanding work. Never fetch facts, results or owner IDs.
        List<AnalysisMonitoringRow> rows = await context.Reports.AsNoTracking().Where(row => row.EndUtc <= nowUtc &&
                (row.EndUtc >= since || row.Status == AnalysisStatus.Pending || row.Status == AnalysisStatus.Processing ||
                    row.Status == AnalysisStatus.RetryScheduled))
            .Select(row => new AnalysisMonitoringRow(row.Kind, row.Status, row.LocalStart, row.TimeZoneId, row.EndUtc,
                row.ScheduledAtUtc, row.NextAttemptAtUtc, row.CompletedAtUtc, row.DataVersion != null,
                row.ViewedAtUtc != null, row.Attempt))
            .Take(maximum + 1).ToListAsync(cancellationToken);
        return rows.Count <= maximum ? rows : throw new InvalidOperationException("Weekly analysis monitoring limit exceeded.");
    }

    public Task<AnalysisReadRow?> FindReportAsync(UserId owner, Guid id, CancellationToken cancellationToken) =>
        Project(Visible(owner).Where(row => row.Id == id), detail: true).SingleOrDefaultAsync(cancellationToken);

    public Task<AnalysisReadRow?> ForWeekAsync(UserId owner, DateOnly monday, CancellationToken cancellationToken) =>
        Project(Visible(owner).Where(row => row.Basis != AnalysisBasis.Trial && row.LocalStart == monday)).SingleOrDefaultAsync(cancellationToken);

    // Erasure retains the reservation. Never promise a replacement for an invisible report.
    public Task<bool> HasReservationAsync(UserId owner, DateOnly monday, DateTime? overlappingTrialStartUtc,
        CancellationToken cancellationToken) =>
        context.Reports.AsNoTracking().AnyAsync(row => row.UserId == owner &&
            ((row.Basis != AnalysisBasis.Trial && row.LocalStart == monday) ||
                (overlappingTrialStartUtc != null && row.Basis == AnalysisBasis.Trial &&
                    row.StartUtc == overlappingTrialStartUtc && row.Status == AnalysisStatus.Cancelled)), cancellationToken);

    public Task<AnalysisReadRow?> LatestTrialAsync(UserId owner, CancellationToken cancellationToken) =>
        Project(Visible(owner).Where(row => row.Basis == AnalysisBasis.Trial).OrderByDescending(row => row.StartUtc).ThenBy(row => row.Id))
            .FirstOrDefaultAsync(cancellationToken);

    public async Task<IReadOnlyList<AnalysisReadRow>> HistoryAsync(
        UserId owner, DateOnly? before, CancellationToken cancellationToken) =>
        await Project(Visible(owner).Where(row => row.Basis != AnalysisBasis.Trial && row.Status != AnalysisStatus.LinkedToTrial &&
                (before == null || row.LocalStart < before))
            .OrderByDescending(row => row.LocalStart).ThenBy(row => row.Id).Take(11)).ToListAsync(cancellationToken);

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

    public async Task<IReadOnlyList<AnalysisClaim>> ExpiredAsync(DateTime nowUtc, CancellationToken cancellationToken) =>
        await context.Reports.AsNoTracking().Where(row => row.Status == AnalysisStatus.Processing && row.LeaseUntilUtc <= nowUtc)
            .OrderBy(row => row.LeaseUntilUtc).ThenBy(row => row.Id)
            .Select(row => new AnalysisClaim(row.UserId, row.Id, row.Attempt, row.FailureCode == "dispatching"))
            .Take(3).ToListAsync(cancellationToken);

    public Task<AnalysisClaim?> ClaimAsync(DateTime nowUtc, CancellationToken cancellationToken) =>
        ExecuteAsync<AnalysisClaim?>(async token => {
            // Serialize admission only. The next READ COMMITTED statement sees other hosts' committed leases.
            await context.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(87123, 41001)", token);
            int active = await context.Reports.AsNoTracking()
                .CountAsync(row => row.Status == AnalysisStatus.Processing && row.LeaseUntilUtc > nowUtc, token);
            if (active >= 3) {
                return null;
            }

            int throttled = await context.Reports.AsNoTracking().Where(row => row.Status == AnalysisStatus.RetryScheduled &&
                row.FailureCode == "rate_limited" && row.NextAttemptAtUtc > nowUtc).Take(3).CountAsync(token);
            if (throttled >= 3) {
                return null;
            }

            List<WeeklyNutritionAnalysis> rows = await context.Reports.FromSql($"""
                SELECT r.*, r.xmin FROM "WeeklyNutritionAnalyses" r
                WHERE ({options.PublicAt(nowUtc)} OR "UserId" = ANY({options.PilotAt(nowUtc)}))
                  AND (("Status" = 'Pending' AND "ScheduledAtUtc" <= {nowUtc})
                    OR ("Status" = 'RetryScheduled' AND "NextAttemptAtUtc" <= {nowUtc}))
                ORDER BY COALESCE("NextAttemptAtUtc", "ScheduledAtUtc"), "Id"
                LIMIT 1 FOR UPDATE SKIP LOCKED
                """).AsTracking().ToListAsync(token);
            if (rows.Count == 0) {
                return null;
            }
            WeeklyNutritionAnalysis report = rows[0];
            report.Claim(nowUtc);
            return new AnalysisClaim(report.UserId, report.Id, report.Attempt);
        }, cancellationToken);

    public async Task<IReadOnlyList<(UserId Owner, Guid ReportId, DateTime Due)>> NotificationsDueAsync(
        DateTime nowUtc, DateTime? afterUtc, Guid afterId, CancellationToken cancellationToken) {
        if (!options.NotificationEnabled || !options.IsEnabled(new DateTimeOffset(nowUtc))) {
            return [];
        }
        UserId[] pilot = [.. options.PilotAt(nowUtc).Select(id => (UserId)id)];
        var rows = await context.Reports.AsNoTracking().Where(row =>
                (options.PublicAt(nowUtc) || Enumerable.Contains(pilot, row.UserId)) && row.Status == AnalysisStatus.Completed &&
                row.NextAttemptAtUtc <= nowUtc && row.VerifiedResultJson != null &&
                (afterUtc == null || row.NextAttemptAtUtc > afterUtc || (row.NextAttemptAtUtc == afterUtc && row.Id.CompareTo(afterId) > 0)))
            .OrderBy(row => row.NextAttemptAtUtc).ThenBy(row => row.Id)
            .Select(row => new { row.UserId, row.Id, row.NextAttemptAtUtc }).Take(100).ToListAsync(cancellationToken);
        return rows.Select(row => (row.UserId, row.Id, row.NextAttemptAtUtc!.Value)).ToArray();
    }

    public void Add(WeeklyNutritionAnalysis report) => context.Reports.Add(report);
}
