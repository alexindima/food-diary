using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

public sealed class WeeklyAnalysisDelivery(IWeeklyAnalysisStore store, IUserAnalysisAccess access, TimeProvider clock) {
    public Task<IReadOnlyList<(UserId Owner, Guid ReportId, DateTime Due)>> DueAsync(DateTime? afterUtc, Guid afterId, CancellationToken cancellationToken) =>
        store.NotificationsDueAsync(clock.GetUtcNow().UtcDateTime, afterUtc, afterId, cancellationToken);

    // The callback stages an in-app notice in this transaction. No transport or AI calls.
    public Task<bool> DeliverAsync(UserId owner, Guid reportId, Func<UserId, Guid, CancellationToken, Task> enqueue,
        CancellationToken cancellationToken) =>
        store.ExecuteAsync(async token => {
            UserAnalysisAccess? profile = await access.LockAsync(owner, token);
            WeeklyNutritionAnalysis? report = await store.FindAsync(owner, reportId, token);
            DateTime now = clock.GetUtcNow().UtcDateTime;
            if (report is not { Status: AnalysisStatus.Completed, VerifiedResultJson: not null, NextAttemptAtUtc: { } due } ||
                due > now) {
                return false;
            }
            bool allowed = profile?.ConsentId == report.ConsentId &&
                string.Equals(profile.NoticeVersion, report.ConsentVersion, StringComparison.Ordinal);
            if (allowed) {
                await enqueue(owner, reportId, token);
            }
            report.CloseNotification(now);
            return allowed;
        }, cancellationToken);
}
