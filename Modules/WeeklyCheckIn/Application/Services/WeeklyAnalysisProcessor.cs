using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.Commands.GenerateWeeklyReport;
using FoodDiary.Modules.Ai.Contracts.Queries.WasWeeklyReportReleased;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

public sealed class WeeklyAnalysisProcessor(IWeeklyAnalysisStore store, IUserAnalysisAccess access,
    ISender sender, WeeklyAnalysisOptions options, TimeProvider clock) {
    private static readonly int[] RetryMinutes = [5, 15, 30, 60];

    public async Task RecoverAsync(CancellationToken cancellationToken) {
        if (!options.IsEnabled(clock.GetUtcNow())) {
            return;
        }
        IReadOnlyList<AnalysisClaim> expired = await store.ExpiredAsync(clock.GetUtcNow().UtcDateTime, cancellationToken);
        foreach (AnalysisClaim claim in expired) {
            // A missing, pending or settled debit is never proof that redispatch is safe.
            bool released = !claim.Dispatching ||
                await sender.Send(new WasWeeklyReportReleasedQuery(claim.Owner.Value, claim.ReportId, claim.Attempt), cancellationToken);
            await FinishAsync(claim, new WeeklyReportOutcome(released ? "expired" : "ambiguous_charge"),
                expired: true, observe: null, cancellationToken);
        }
    }

    public Task<bool> ProcessOneAsync(CancellationToken cancellationToken) =>
        ProcessOneAsync(observe: null, cancellationToken);

    public async Task<bool> ProcessOneAsync(Action<AnalysisAttemptLog>? observe, CancellationToken cancellationToken) {
        if (!options.ProcessingEnabled || !options.IsEnabled(clock.GetUtcNow())) {
            return false;
        }
        AnalysisClaim? claim = await store.ClaimAsync(clock.GetUtcNow().UtcDateTime, cancellationToken);
        if (claim is null) {
            return false;
        }

        WeeklyReportOutcome result = await sender.Send(new GenerateWeeklyReportCommand(claim.Owner.Value, claim.ReportId, claim.Attempt), cancellationToken);
        if (result.ReservationId is not null && result.Failure is "transport" or "provider_error" or "timeout" or "circuit_open" or "rate_limited" &&
            !await sender.Send(new WasWeeklyReportReleasedQuery(claim.Owner.Value, claim.ReportId, claim.Attempt), cancellationToken)) {
            result = new WeeklyReportOutcome("ambiguous_charge");
        }
        await FinishAsync(claim, result, expired: false, observe, cancellationToken);
        return true;
    }

    private async Task FinishAsync(AnalysisClaim claim, WeeklyReportOutcome result, bool expired,
        Action<AnalysisAttemptLog>? observe, CancellationToken cancellationToken) {
        (string state, WeeklyNutritionAnalysis? settled) = await store.ExecuteAsync<(string, WeeklyNutritionAnalysis?)>(async token => {
            UserAnalysisAccess? profile = await access.LockAsync(claim.Owner, token);
            WeeklyNutritionAnalysis? report = await store.FindAsync(claim.Owner, claim.ReportId, token);
            DateTime now = clock.GetUtcNow().UtcDateTime;
            if (report is null || report.Status != AnalysisStatus.Processing || report.Attempt != claim.Attempt ||
                expired != (report.LeaseUntilUtc <= now)) {
                return ("ignored", null);
            }
            if (profile is null || report.ConsentId != profile.ConsentId ||
                !string.Equals(report.ConsentVersion, profile.NoticeVersion, StringComparison.Ordinal)) {
                report.Cancel(now);
                return ("cancelled", report);
            }
            if (result is { Failure: null, VerifiedJson: not null }) {
                DateTime notify = report.Kind == AnalysisKind.Trial ? now : WeeklyAnalysisPeriod.Restore(report)!.MondayAtUtc(9);
                return report.Complete(claim.Attempt, now, result.VerifiedJson, notify) ? ("published", report) : ("ignored", null);
            }

            DateTime? retry = RetryAt(result, claim.Attempt, now);
            return report.Fail(claim.Attempt, now, result.Failure ?? "invalid_response", retry, expired)
                ? (retry.HasValue ? "retry" : "failed", report) : ("ignored", null);
        }, cancellationToken);
        if (settled is { } report) {
            DateTime observed = clock.GetUtcNow().UtcDateTime;
            WeeklyAnalysisMetrics.Settled(state, report, observed);
            double? delay = state is "retry" && report.NextAttemptAtUtc is { } next
                ? Math.Max(0, (next - observed).TotalMilliseconds) : null;
            observe?.Invoke(new AnalysisAttemptLog(report.Id, claim.Attempt, state, report.FailureCode, report.Model, delay));
        }
    }

    internal static DateTime? RetryAt(WeeklyReportOutcome result, int attempt, DateTime now) {
        if (attempt > RetryMinutes.Length ||
            result.Failure is not ("circuit_open" or "rate_limited" or "timeout" or "transport" or "provider_error" or "expired")) {
            return null;
        }

        var minimum = TimeSpan.FromMinutes(RetryMinutes[attempt - 1]);
        TimeSpan delay = result.RetryAfter is { } after && after > minimum ? after : minimum;
        return now.Add(delay).AddSeconds(Random.Shared.Next(31));
    }
}
