using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

public sealed class WeeklyAnalysisProcessor(IWeeklyAnalysisStore store, IUserAnalysisAccess access,
    IWeeklyReportGenerator generator, WeeklyAnalysisOptions options, TimeProvider clock) {
    private static readonly int[] RetryMinutes = [5, 15, 30, 60];

    public async Task RecoverAsync(CancellationToken cancellationToken) {
        if (!options.IsEnabled(clock.GetUtcNow())) {
            return;
        }
        IReadOnlyList<AnalysisClaim> expired = await store.ExpiredAsync(clock.GetUtcNow().UtcDateTime, cancellationToken);
        foreach (AnalysisClaim claim in expired) {
            // A missing, pending or settled debit is never proof that redispatch is safe.
            bool released = !claim.Dispatching ||
                await generator.WasReleasedAsync(claim.Owner.Value, claim.ReportId, claim.Attempt, cancellationToken);
            await FinishAsync(claim, new WeeklyReportOutcome(released ? "expired" : "ambiguous_charge"),
                expired: true, cancellationToken);
        }
    }

    public async Task<bool> ProcessOneAsync(CancellationToken cancellationToken) {
        if (!options.IsEnabled(clock.GetUtcNow())) {
            return false;
        }
        AnalysisClaim? claim = await store.ClaimAsync(clock.GetUtcNow().UtcDateTime, cancellationToken);
        if (claim is null) {
            return false;
        }

        WeeklyReportOutcome result = await generator.GenerateAsync(claim.Owner.Value, claim.ReportId, claim.Attempt, cancellationToken);
        if (result.ReservationId is not null && result.Failure is "transport" or "provider_error" or "timeout" or "rate_limited" &&
            !await generator.WasReleasedAsync(claim.Owner.Value, claim.ReportId, claim.Attempt, cancellationToken)) {
            result = new WeeklyReportOutcome("ambiguous_charge");
        }
        await FinishAsync(claim, result, expired: false, cancellationToken);
        return true;
    }

    private Task<bool> FinishAsync(AnalysisClaim claim, WeeklyReportOutcome result, bool expired, CancellationToken cancellationToken) =>
        store.ExecuteAsync(async token => {
            UserAnalysisAccess? profile = await access.LockAsync(claim.Owner, token);
            WeeklyNutritionAnalysis? report = await store.FindAsync(claim.Owner, claim.ReportId, token);
            DateTime now = clock.GetUtcNow().UtcDateTime;
            if (report is null || report.Status != AnalysisStatus.Processing || report.Attempt != claim.Attempt ||
                expired != (report.LeaseUntilUtc <= now)) {
                return false;
            }
            if (profile is null || report.ConsentId != profile.ConsentId ||
                !string.Equals(report.ConsentVersion, profile.NoticeVersion, StringComparison.Ordinal)) {
                report.Cancel(now);
                return false;
            }
            if (result is { Failure: null, VerifiedJson: not null }) {
                DateTime notify = report.Kind == AnalysisKind.Trial ? now : WeeklyAnalysisPeriod.Restore(report)!.MondayAtUtc(9);
                return report.Complete(claim.Attempt, now, result.VerifiedJson, notify);
            }

            return report.Fail(claim.Attempt, now, result.Failure ?? "invalid_response", RetryAt(result, claim.Attempt, now), expired);
        }, cancellationToken);

    internal static DateTime? RetryAt(WeeklyReportOutcome result, int attempt, DateTime now) {
        if (attempt > RetryMinutes.Length ||
            result.Failure is not ("rate_limited" or "timeout" or "transport" or "provider_error" or "expired")) {
            return null;
        }

        var minimum = TimeSpan.FromMinutes(RetryMinutes[attempt - 1]);
        TimeSpan delay = result.RetryAfter is { } after && after > minimum ? after : minimum;
        return now.Add(delay).AddSeconds(Random.Shared.Next(31));
    }
}
