using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.Commands.RenewWeeklyReportLease;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Commands.RenewWeeklyReportLease;

public sealed class RenewWeeklyReportLeaseCommandHandler(WeeklyAnalysisPreparation preparation, WeeklyAnalysisOptions options,
    TimeProvider clock, IWeeklyAnalysisStore store) : IRequestHandler<RenewWeeklyReportLeaseCommand, bool> {
    public Task<bool> Handle(RenewWeeklyReportLeaseCommand request, CancellationToken cancellationToken) =>
        store.ExecuteAsync(token => RenewAsync(request, token), cancellationToken);

    private async Task<bool> RenewAsync(RenewWeeklyReportLeaseCommand job, CancellationToken cancellationToken) {
        if (!options.ProcessingEnabled || !options.IsEnabled(clock.GetUtcNow()) || !options.Includes(job.Owner, clock.GetUtcNow().UtcDateTime)) {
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
            report.Renew(job.Attempt, clock.GetUtcNow().UtcDateTime, job.BeginTransfer);
    }
}
