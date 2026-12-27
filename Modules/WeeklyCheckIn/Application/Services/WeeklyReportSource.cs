using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

internal sealed class WeeklyReportSource(WeeklyAnalysisPreparation preparation, WeeklyAnalysisOptions options,
    TimeProvider clock, IWeeklyAnalysisStore store) : IWeeklyReportSource {
    public async Task<WeeklyReportJob?> PrepareAsync(Guid owner, Guid reportId, int attempt, CancellationToken cancellationToken) {
        PreparedAnalysis? prepared = await preparation.PrepareAsync((UserId)owner, reportId, attempt, cancellationToken);
        if (prepared?.Input is not { } input) {
            return null;
        }

        WeeklyNutritionAnalysis? report = await preparation.LoadAsync((UserId)owner, reportId, cancellationToken);
        if (report is not { Status: AnalysisStatus.Processing, PromptVersion: not null, SchemaVersion: not null, Model: not null } ||
            !report.OwnsLease(attempt, clock.GetUtcNow().UtcDateTime) || !string.Equals(report.DataVersion, prepared.DataVersion, StringComparison.Ordinal)) {
            return null;
        }

        return new WeeklyReportJob(owner, report.Id, report.StartUtc, report.EndUtc, report.Kind == AnalysisKind.Trial,
            attempt, prepared.DataVersion,
            new WeeklyReportVersion(report.PromptVersion, report.SchemaVersion, report.Model), Map(input));
    }

    public Task<bool> IsCurrentAsync(WeeklyReportJob job, bool beginTransfer, CancellationToken cancellationToken) =>
        store.ExecuteAsync(token => RenewAsync(job, beginTransfer, token), cancellationToken);

    private async Task<bool> RenewAsync(WeeklyReportJob job, bool beginTransfer, CancellationToken cancellationToken) {
        if (!options.IsEnabled(clock.GetUtcNow())) {
            return false;
        }
        WeeklyNutritionAnalysis? report = await preparation.AuthorizedAsync((UserId)job.Owner, job.ReportId, cancellationToken);
        return report is { Status: AnalysisStatus.Processing } && report.UserId.Value == job.Owner &&
            report.CanProcess(report.ConsentId, clock.GetUtcNow().UtcDateTime) &&
            report.StartUtc == job.StartUtc && report.EndUtc == job.EndUtc && (report.Kind == AnalysisKind.Trial) == job.Trial &&
            string.Equals(report.DataVersion, job.DataVersion, StringComparison.Ordinal) &&
            string.Equals(report.Model, job.Version.Model, StringComparison.Ordinal) &&
            string.Equals(report.PromptVersion, job.Version.Prompt, StringComparison.Ordinal) &&
            string.Equals(report.SchemaVersion, job.Version.Schema, StringComparison.Ordinal) &&
            report.Renew(job.Attempt, clock.GetUtcNow().UtcDateTime, beginTransfer);
    }

    private static WeeklyDiary Map(AnalysisInput input) {
        AnalysisEvidence evidence = input.Evidence;
        return new WeeklyDiary(input.Locale, evidence.Level == AnalysisCoverageLevel.Limited,
            evidence.LoggedDays, evidence.ComparableDays,
            [.. input.Days.Select(d => new WeeklyDay(d.Number, d.Date.DayOfWeek, d.Partial, Values(d.Goal), Values(d.Recorded),
                [.. d.Meals.Select(m => new WeeklyMeal(m.Time, m.Type, Values(m.Totals)!,
                    [.. m.Foods.Select(f => new WeeklyFood(f.Name, f.Amount, f.Unit!))]))]))],
            [.. evidence.Facts.Select(f => new WeeklyFact(f.Id, f.Kind, f.Period, f.Days, f.Metric, f.Value,
                f.Subject, f.Reference, f.Difference, f.ReferenceDays))],
            [.. evidence.Metrics.Select(m => new WeeklyMetric(m.Metric, m.KnownDays, m.ComparableDays, m.WithinGoalDays, m.TolerancePercent))]);
    }

    private static double?[]? Values(AnalysisNutrients? n) =>
        n is null ? null : [n.Calories, n.Protein, n.Fat, n.Carbs, n.Fiber];
}
