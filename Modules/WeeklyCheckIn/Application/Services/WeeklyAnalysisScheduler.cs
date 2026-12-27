using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

public sealed class WeeklyAnalysisScheduler(
    WeeklyAnalysisOptions options, TimeProvider clock, IUserAnalysisAccess access,
    IWeeklyAnalysisStore store, WeeklyAnalysisRegistry registry, IWeeklyAnalysisReader reader) {
    public async Task RunAsync(CancellationToken cancellationToken) {
        DateTime now = clock.GetUtcNow().UtcDateTime;
        if (!options.SchedulerEnabled || options.EnabledFromUtc is not { } rollout || rollout.UtcDateTime > now) {
            return;
        }

        DateTime since = rollout.UtcDateTime;
        await ScanAsync(monday: null, since, now, cancellationToken);
        // A local Monday midnight can fall on Sunday UTC. Inspect each close
        // separately so even a long outage never materializes an unbounded history.
        var close = DateOnly.FromDateTime(since.AddDays(-1));
        close = close.AddDays((8 - (int)close.DayOfWeek) % 7);
        while (close <= DateOnly.FromDateTime(now.AddDays(1))) {
            await ScanAsync(close.AddDays(-7), since, now, cancellationToken);
            close = close.AddDays(7);
        }
        DateTime sampled = clock.GetUtcNow().UtcDateTime;
        WeeklyAnalysisMetrics.Refresh(await reader.MonitoringAsync(sampled, cancellationToken), sampled);
    }

    private async Task ScanAsync(DateOnly? monday, DateTime since, DateTime now, CancellationToken token) {
        var anchor = monday?.AddDays(7).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        long cursor = 0;
        while (true) {
            IReadOnlyList<AnalysisCandidate> page = await access.ReadCandidatesAsync(cursor, anchor, since, now, token);
            if (page.Count == 0) {
                return;
            }
            cursor = page[^1].WindowId;
            AnalysisCandidate[] due = [.. page.Where(candidate => options.Includes(candidate.Owner.Value) && (monday is null ||
                (WeeklyAnalysisPeriod.Week(monday.Value, candidate.TimeZoneId) is { } period &&
                    period.EndUtc > since && period.EndUtc <= now))).DistinctBy(candidate => candidate.Owner)];
            if (due.Length == 0) {
                continue;
            }
            IReadOnlySet<(UserId Owner, DateTime? Trial)> known = await store.ReservedAsync([.. due.Select(item => item.Owner)], monday, token);
            foreach (AnalysisCandidate candidate in due) {
                if (!known.Contains((candidate.Owner, monday.HasValue ? null : candidate.TrialStartUtc))) {
                    // Discovery is advisory. Re-read the historical entitlement under the owner lock.
                    await registry.ReserveAsync(candidate.Owner, monday, token);
                }
            }
        }
    }
}
