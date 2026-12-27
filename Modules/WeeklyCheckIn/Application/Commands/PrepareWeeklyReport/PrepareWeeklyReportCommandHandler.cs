using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.Commands.PrepareWeeklyReport;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Commands.PrepareWeeklyReport;

public sealed class PrepareWeeklyReportCommandHandler(WeeklyAnalysisPreparation preparation, TimeProvider clock,
    WeeklyAnalysisOptions options)
    : IRequestHandler<PrepareWeeklyReportCommand, WeeklyReportJob?> {
    public async Task<WeeklyReportJob?> Handle(PrepareWeeklyReportCommand request, CancellationToken cancellationToken) {
        (Guid owner, Guid reportId, int attempt) = request;
        if (!options.ProcessingEnabled || !options.Includes(owner, clock.GetUtcNow().UtcDateTime)) {
            return null;
        }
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
