using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

public sealed class WeeklyAnalysisDelivery(IWeeklyAnalysisStore store, IUserAnalysisAccess access, TimeProvider clock,
    WeeklyAnalysisOptions options)
    : IWeeklyAnalysisPushEligibility {
    private const int Morning = 9;
    private const int Evening = 21;

    private bool CanDeliver(UserId owner) =>
        options.NotificationEnabled && options.IsEnabled(clock.GetUtcNow()) && options.Includes(owner.Value, clock.GetUtcNow().UtcDateTime);

    // Called in a fresh scope for each device. Release the owner transaction before transport.
    public Task<WeeklyAnalysisPushDecision> CheckAsync(UserId owner, Guid reportId, CancellationToken cancellationToken) {
        if (!CanDeliver(owner)) {
            // Keep an already queued push pending. Recheck eligibility and quiet hours on resume.
            return Task.FromResult(WeeklyAnalysisPushDecision.Defer(clock.GetUtcNow().UtcDateTime.AddMinutes(15)));
        }
        return store.ExecuteAsync(async token => {
            UserAnalysisAccess? profile = await access.LockAsync(owner, token);
            WeeklyNutritionAnalysis? report = await store.FindAsync(owner, reportId, token);
            if (report is not {
                Status: AnalysisStatus.Completed, VerifiedResultJson: not null, ViewedAtUtc: null,
                CompletedAtUtc: { } completed,
            } || !HasConsent(profile, report)) {
                return WeeklyAnalysisPushDecision.Skip;
            }

            WeeklyAnalysisPeriod period = WeeklyAnalysisPeriod.Restore(report)
                ?? throw new InvalidOperationException("The report time zone is unavailable.");
            DateTime now = clock.GetUtcNow().UtcDateTime;
            DateTime earliest = report.Kind == AnalysisKind.Trial ? completed : period.MondayAtUtc(Morning);
            DateTime candidate = new(Math.Max(now.Ticks, Math.Max(earliest.Ticks, completed.Ticks)), DateTimeKind.Utc);
            DateTime local = TimeZoneInfo.ConvertTimeFromUtc(candidate, period.Zone);
            if (local.Hour is < Morning or >= Evening) {
                DateTime morning = local.Date.AddDays(local.Hour >= Evening ? 1 : 0).AddHours(Morning);
                candidate = TimeZoneInfo.ConvertTimeToUtc(DateTime.SpecifyKind(morning, DateTimeKind.Unspecified), period.Zone);
            }
            return candidate > now ? WeeklyAnalysisPushDecision.Defer(candidate) : WeeklyAnalysisPushDecision.Send;
        }, cancellationToken);
    }

    private static bool HasConsent(UserAnalysisAccess? profile, WeeklyNutritionAnalysis report) =>
        profile?.ConsentId == report.ConsentId &&
        string.Equals(profile.NoticeVersion, report.ConsentVersion, StringComparison.Ordinal);

    public Task<IReadOnlyList<(UserId Owner, Guid ReportId, DateTime Due)>> DueAsync(DateTime? afterUtc, Guid afterId, CancellationToken cancellationToken) =>
        store.NotificationsDueAsync(clock.GetUtcNow().UtcDateTime, afterUtc, afterId, cancellationToken);

    // Stage the feed entry and any eligible push in the same owner transaction.
    public async Task<bool> DeliverAsync(UserId owner, Guid reportId, Func<NotificationRequest, bool, CancellationToken, Task> enqueue,
        CancellationToken cancellationToken) {
        if (!CanDeliver(owner)) {
            return false;
        }
        string outcome = await store.ExecuteAsync(async token => {
            UserAnalysisAccess? profile = await access.LockAsync(owner, token);
            WeeklyNutritionAnalysis? report = await store.FindAsync(owner, reportId, token);
            DateTime now = clock.GetUtcNow().UtcDateTime;
            if (report is not { Status: AnalysisStatus.Completed, VerifiedResultJson: not null, NextAttemptAtUtc: { } due } ||
                due > now) {
                return "ignored";
            }
            bool allowed = HasConsent(profile, report);
            if (allowed) {
                var intent = NotificationIntent.WeeklyNutritionAnalysisReady(reportId, report.Kind == AnalysisKind.Trial);
                await enqueue(new NotificationRequest(owner, intent), report.ViewedAtUtc is null, token);
            }
            report.CloseNotification(now);
            string feed = report.ViewedAtUtc.HasValue ? "skip_viewed" : "feed";
            return allowed ? feed : "skip_consent";
        }, cancellationToken);
        if (outcome is not "ignored") {
            WeeklyAnalysisMetrics.Record(outcome);
            if (outcome is "skip_viewed") {
                WeeklyAnalysisMetrics.Record("feed");
            }
        }
        return outcome is "feed" or "skip_viewed";
    }
}
