using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

public sealed class WeeklyAnalysisPreparation(IWeeklyAnalysisStore store, IUserAnalysisAccess access,
    AnalysisSnapshotBuilder builder, WeeklyAnalysisOptions options, TimeProvider clock) {
    public Task<PreparedAnalysis?> PrepareAsync(UserId owner, Guid reportId, CancellationToken cancellationToken) =>
        PrepareAsync(owner, reportId, attempt: 0, cancellationToken);

    internal async Task<PreparedAnalysis?> PrepareAsync(UserId owner, Guid reportId, int attempt, CancellationToken cancellationToken) {
        if (!options.IsEnabled(clock.GetUtcNow())) {
            return null;
        }
        WeeklyNutritionAnalysis? report = await LoadAsync(owner, reportId, cancellationToken);
        if (report?.CanPrepare(attempt, clock.GetUtcNow().UtcDateTime) != true) {
            return null;
        }

        var period = WeeklyAnalysisPeriod.Restore(report);
        if (period is null) {
            return null;
        }

        // Release the owner lock before the bounded repeatable read. A second
        // authorization under lock fences both withdrawal and a concurrent winner.
        bool trial = report.Kind == AnalysisKind.Trial;
        AnalysisSnapshot? snapshot = await builder.ReadAsync(owner, period, includePrevious: !trial,
            report.SchemaVersion is WeeklyReportVersion.QualitySchema, cancellationToken);
        return await store.ExecuteAsync<PreparedAnalysis?>(async token => {
            UserAnalysisAccess? profile = await access.LockAsync(owner, token);
            if (profile is null) {
                return null;
            }
            WeeklyNutritionAnalysis? current = await AuthorizedAsync(owner, reportId, profile, token);
            if (current?.CanPrepare(attempt, clock.GetUtcNow().UtcDateTime) != true || current.ConsentId != report.ConsentId) {
                return null;
            }
            DateTime now = clock.GetUtcNow().UtcDateTime;
            string language = current.DataVersion is null ? LanguageCode.FromPreferred(profile.Language).Value : current.Language;
            PreparedAnalysis? candidate = snapshot is null ? null : AnalysisPayload.Prepare(snapshot, language, trial);
            if (current.DataVersion is not null) {
                if (candidate is not null && string.Equals(current.DataVersion, candidate.DataVersion, StringComparison.Ordinal)) {
                    return candidate with { CutoffUtc = AnalysisPayload.Cutoff(current.FactsJson!) };
                }
                if (attempt > 0) {
                    current.Fail(attempt, now, "input_changed", retryUtc: null);
                }
                return null;
            }

            if (candidate is null) {
                current.RejectOversizedSnapshot(now);
                return null;
            }
            current.RecordSnapshot(candidate.DataVersion, AnalysisPayload.DisplayFacts(candidate), candidate.Evidence.CanGenerate, now, language);
            return candidate;
        }, cancellationToken);
    }

    // An owner read can flag a stale report without modifying its facts or enqueuing new work.
    public async Task<bool?> HasChangedAsync(UserId owner, Guid reportId, CancellationToken cancellationToken) {
        WeeklyNutritionAnalysis? report = await LoadAsync(owner, reportId, cancellationToken);
        if (report?.DataVersion is null || WeeklyAnalysisPeriod.Restore(report) is not { } period) {
            return null;
        }
        PreparedAnalysis? candidate = await BuildAsync(report, period, cancellationToken);
        return !string.Equals(candidate?.DataVersion, report.DataVersion, StringComparison.Ordinal);
    }

    private async Task<PreparedAnalysis?> BuildAsync(WeeklyNutritionAnalysis report, WeeklyAnalysisPeriod period,
        CancellationToken token) {
        bool trial = report.Kind == AnalysisKind.Trial;
        AnalysisSnapshot? snapshot = await builder.ReadAsync(report.UserId, period, includePrevious: !trial,
            report.SchemaVersion is WeeklyReportVersion.QualitySchema, token);
        return snapshot is null ? null : AnalysisPayload.Prepare(snapshot, report.Language, trial);
    }

    internal Task<WeeklyNutritionAnalysis?> LoadAsync(UserId owner, Guid id, CancellationToken token) =>
        store.ExecuteAsync(inner => AuthorizedAsync(owner, id, inner), token);

    internal async Task<WeeklyNutritionAnalysis?> AuthorizedAsync(UserId owner, Guid id, CancellationToken token) {
        UserAnalysisAccess? profile = await access.LockAsync(owner, token);
        return profile is null ? null : await AuthorizedAsync(owner, id, profile, token);
    }

    private async Task<WeeklyNutritionAnalysis?> AuthorizedAsync(UserId owner, Guid id, UserAnalysisAccess profile, CancellationToken token) {
        WeeklyNutritionAnalysis? report = await store.FindAsync(owner, id, token);
        return report?.ConsentId == profile.ConsentId &&
            string.Equals(report.ConsentVersion, profile.NoticeVersion, StringComparison.Ordinal) ? report : null;
    }
}
