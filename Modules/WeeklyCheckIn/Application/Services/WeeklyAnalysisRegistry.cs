using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.Queries.GetWeeklyReportVersion;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

/// <summary>Reserve one original trial and at most one requested calendar week in an owner transaction.</summary>
public sealed class WeeklyAnalysisRegistry(
    IWeeklyAnalysisStore store,
    IUserAnalysisAccess access,
    TimeProvider clock,
    WeeklyAnalysisOptions options,
    ISender sender) {
    public async Task<AnalysisReservation> ReserveAsync(UserId owner, DateOnly? monday, CancellationToken cancellationToken) {
        if (!options.SchedulerEnabled || !options.IsEnabled(clock.GetUtcNow()) || !options.Includes(owner.Value, clock.GetUtcNow().UtcDateTime)) {
            return AnalysisReservation.None;
        }
        WeeklyReportVersion version = await sender.Send(new GetWeeklyReportVersionQuery(), cancellationToken);
        return await store.ExecuteAsync(token => ReserveLockedAsync(owner, monday, version, token), cancellationToken);
    }

    private async Task<AnalysisReservation> ReserveLockedAsync(UserId owner, DateOnly? monday, WeeklyReportVersion version, CancellationToken token) {
        UserAnalysisAccess? profile = await access.LockAsync(owner, token);
        if (profile is null) {
            return AnalysisReservation.None;
        }

        DateTime now = clock.GetUtcNow().UtcDateTime;
        string language = LanguageCode.FromPreferred(profile.Language).Value;
        var grant = new AnalysisAuthorization(owner, profile.ConsentId, profile.NoticeVersion, language, AnalysisBasis.Trial);
        WeeklyNutritionAnalysis? trial = await ReserveTrialAsync(profile, grant, version, now, token);
        if (monday is null) {
            return new AnalysisReservation(trial?.Id, WeekId: null);
        }

        WeeklyNutritionAnalysis? existing = await store.FindWeekAsync(owner, monday.Value, token);
        if (existing is not null) {
            return new AnalysisReservation(trial?.Id, existing.ConsentId == profile.ConsentId ? existing.Id : null);
        }

        // Local midnight can fall on either side of UTC midnight. Only read the
        // intervals that could cover this close, independently of outage duration.
        var anchor = monday.Value.AddDays(7).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        IReadOnlyList<AnalysisCoverage> intervals = await access.ReadCoverageAsync(owner, profile.ConsentId,
            anchor.AddDays(-1), anchor.AddDays(1), token);
        foreach (AnalysisCoverage window in intervals) {
            var week = WeeklyAnalysisPeriod.Week(monday.Value, window.TimeZoneId ?? profile.TimeZoneId);
            if (week is null || week.EndUtc > now || week.EndUtc <= options.Admission(owner.Value) || !week.CoveredAtClose(window.FromUtc, window.UntilUtc)) {
                continue;
            }

            AnalysisBasis basis;
            if (window.HasPremiumRole && week.CoveredAtClose(window.FromUtc, window.PremiumEndsAtUtc)) {
                basis = AnalysisBasis.Premium;
            } else if (window.ManualEndsAtUtc >= week.EndUtc) {
                basis = AnalysisBasis.ManualPremium;
            } else {
                break;
            }
            WeeklyNutritionAnalysis? linked = trial is not null && week.IsCoveredByTrial(trial.StartUtc, trial.EndUtc) ? trial : null;
            var report = WeeklyNutritionAnalysis.Reserve(grant with { Basis = basis }, week.ToPeriod(), now, linked, week.SlotUtc(owner.Value));
            report.PinGeneration(version.Prompt, version.Schema, version.Model);
            store.Add(report);
            return new AnalysisReservation(trial?.Id, report.Id);
        }
        return new AnalysisReservation(trial?.Id, WeekId: null);
    }

    private async Task<WeeklyNutritionAnalysis?> ReserveTrialAsync(
        UserAnalysisAccess profile, AnalysisAuthorization grant, WeeklyReportVersion version, DateTime now, CancellationToken token) {
        if (profile.TrialStartUtc is not { } start || profile.TrialEndUtc is not { } end ||
            start > now || end <= start || end <= options.Admission(grant.UserId.Value) || profile.AcceptedAtUtc >= end) {
            return null;
        }

        WeeklyNutritionAnalysis? existing = await store.FindTrialAsync(grant.UserId, start, token);
        if (existing is not null) {
            return existing.ConsentId == profile.ConsentId ? existing : null;
        }

        IReadOnlyList<AnalysisCoverage> intervals = await access.ReadCoverageAsync(grant.UserId, grant.ConsentId, start, end, token);
        AnalysisCoverage? activation = intervals.FirstOrDefault(item => item.TrialStartUtc == start);
        if (activation is null) {
            return null;
        }
        var trial = WeeklyAnalysisPeriod.Trial(start, end, activation.TimeZoneId ?? profile.TimeZoneId);
        if (trial is null) {
            return null;
        }
        var report = WeeklyNutritionAnalysis.Reserve(grant, trial.ToPeriod(), now);
        report.PinGeneration(version.Prompt, version.Schema, version.Model);
        store.Add(report);
        return report;
    }

    /// <summary>Recheck the stored grant immediately before transfer or publication without renewing ordinary AI access.</summary>
    public Task<bool> CanProcessAsync(UserId owner, Guid reportId, CancellationToken cancellationToken) {
        if (!options.ProcessingEnabled || !options.IsEnabled(clock.GetUtcNow()) || !options.Includes(owner.Value, clock.GetUtcNow().UtcDateTime)) {
            return Task.FromResult(false);
        }
        return store.ExecuteAsync(async token => {
            UserAnalysisAccess? profile = await access.LockAsync(owner, token);
            WeeklyNutritionAnalysis? report = await store.FindAsync(owner, reportId, token);
            if (report is null) {
                return false;
            }
            DateTime now = clock.GetUtcNow().UtcDateTime;
            if (profile is null || report.ConsentId != profile.ConsentId ||
                !string.Equals(report.ConsentVersion, profile.NoticeVersion, StringComparison.Ordinal)) {
                report.Cancel(now);
                return false;
            }
            return report.CanProcess(profile.ConsentId, now);
        }, cancellationToken);
    }
}
