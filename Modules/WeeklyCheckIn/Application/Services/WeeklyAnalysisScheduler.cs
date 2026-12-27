using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

public sealed class WeeklyAnalysisScheduler(
    WeeklyAnalysisOptions options, TimeProvider clock, IUserAnalysisAccess access,
    IWeeklyAnalysisStore store, WeeklyAnalysisRegistry registry, IWeeklyAnalysisReader reader) {
    public static void Monitor(WeeklyAnalysisOptions schedule) => WeeklyAnalysisMetrics.Monitor(schedule);

    public async Task RunAsync(CancellationToken cancellationToken) {
        DateTime now = clock.GetUtcNow().UtcDateTime;
        if (!options.SchedulerEnabled || options.EnabledFromUtc is not { } rollout || rollout.UtcDateTime > now) {
            return;
        }

        DateTime since = rollout.UtcDateTime;
        await ScanAsync(monday: null, since, now, cancellationToken);
        foreach (DateOnly monday in Closures(since, now)) {
            await ScanAsync(monday, since, now, cancellationToken);
        }
        DateTime sampled = clock.GetUtcNow().UtcDateTime;
        WeeklyAnalysisMetrics.Refresh(await reader.MonitoringAsync(sampled, cancellationToken), sampled);
    }

    // Keep the two most recent closes hot. Sweep two older weeks per five-minute
    // slot using a clock-based cursor shared across restarts. Missed slices recur.
    internal static IEnumerable<DateOnly> Closures(DateTime since, DateTime now) {
        var first = DateOnly.FromDateTime(since.AddDays(-1));
        first = first.AddDays((8 - (int)first.DayOfWeek) % 7);
        int count = 1 + ((DateOnly.FromDateTime(now.AddDays(1)).DayNumber - first.DayNumber) / 7);
        if (first > DateOnly.FromDateTime(now.AddDays(1))) {
            yield break;
        }
        for (int index = count - 1; index >= Math.Max(count - 2, 0); index--) {
            yield return first.AddDays((index - 1) * 7);
        }
        int pages = (count - 1) / 2;
        if (pages > 0) {
            int offset = (int)(now.Ticks / TimeSpan.FromMinutes(5).Ticks % pages) * 2;
            for (int index = offset; index < Math.Min(offset + 2, count - 2); index++) {
                yield return first.AddDays((index - 1) * 7);
            }
        }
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
            AnalysisCandidate[] due = [.. page.Where(candidate => options.Includes(candidate.Owner.Value, now) && (monday is null ||
                (WeeklyAnalysisPeriod.Week(monday.Value, candidate.TimeZoneId) is { } period &&
                    period.EndUtc > options.Admission(candidate.Owner.Value) && period.EndUtc <= now))).DistinctBy(candidate => candidate.Owner)];
            if (due.Length == 0) {
                continue;
            }
            IReadOnlySet<(UserId Owner, DateTime? Trial)> known = await store.ReservedAsync([.. due.Select(item => item.Owner)], monday, token);
            foreach (AnalysisCandidate candidate in due) {
                if (!known.Contains((candidate.Owner, monday.HasValue ? null : candidate.TrialStartUtc))) {
                    // Discovery is advisory. Re-read the historical entitlement under the owner lock.
                    try {
                        await registry.ReserveAsync(candidate.Owner, monday, token);
                    } catch (AnalysisCoverageLimitException) {
                        // No partial entitlement. The next sweep retries this owner. Storage failures still abort.
                        WeeklyAnalysisMetrics.Record("coverage_limit");
                    }
                }
            }
        }
    }
}
