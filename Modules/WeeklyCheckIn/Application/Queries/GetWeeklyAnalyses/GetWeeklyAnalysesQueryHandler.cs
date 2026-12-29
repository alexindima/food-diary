using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalyses;

public sealed class GetWeeklyAnalysesQueryHandler(IWeeklyAnalysisReader reports, ICurrentUserAccessService users,
    IAnalysisMealReader meals, TimeProvider clock, IReadSnapshotExecutor snapshots,
    IWeeklyAnalysisOfferPolicy offers, IUserAiProfileReadService profiles, IUserPrivacyStateReader privacy,
    IUserAnalysisCoverageReader coverage, WeeklyAnalysisOptions options)
    : IQueryHandler<GetWeeklyAnalysesQuery, Result<AnalysisHistory>> {
    private static readonly ReadSnapshotBudget Budget = new(TimeSpan.FromSeconds(15), MaximumQueries: 12);

    public Task<Result<AnalysisHistory>> Handle(GetWeeklyAnalysesQuery query, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(Budget, token => ReadAsync(query, token), cancellationToken);

    private async Task<Result<AnalysisHistory>> ReadAsync(GetWeeklyAnalysesQuery query, CancellationToken token) {
        Result<UserId> user = await CurrentUserAccessResolver.ResolveAsync(query.UserId, users, token);
        if (user.IsFailure) {
            return Result.Failure<AnalysisHistory>(user.Error);
        }
        if (query.WeekStart.DayOfWeek != DayOfWeek.Monday) {
            return Result.Failure<AnalysisHistory>(Errors.Validation.Invalid(nameof(query.WeekStart), "Select a Monday."));
        }

        AnalysisReadRow? selected = await reports.ForWeekAsync(user.Value, query.WeekStart, token);
        DateOnly? unreserved = selected is null && query.Before is null ? query.WeekStart : null;
        AnalysisReadRow? trial = await reports.LatestTrialAsync(user.Value, token);
        if (selected?.TrialReportId is { } linked) {
            selected = trial?.Id == linked ? trial : await reports.FindReportAsync(user.Value, linked, token);
        }
        IReadOnlyList<AnalysisReadRow> rows = await reports.HistoryAsync(user.Value, query.Before, token);
        (string availability, bool expecting) = await AvailabilityAsync(user.Value, unreserved, token);
        return Result.Success(new AnalysisHistory(selected is null ? null : AnalysisSummary.From(selected),
            trial is null ? null : AnalysisSummary.From(trial), await LoggedDaysAsync(user.Value, trial, token),
            [.. rows.Take(10).Select(AnalysisSummary.From)], rows.Count > 10 ? rows[9].LocalStart : null,
            availability) { ExpectingReport = expecting });
    }

    // Current setup guides the next report. Previously earned reports keep their own status and access.
    private async Task<(string Availability, bool Expecting)> AvailabilityAsync(UserId owner, DateOnly? unreserved, CancellationToken token) {
        if (!offers.IsAvailable(owner)) {
            return ("disabled", false);
        }

        Result<UserAiProfileModel> profile = await profiles.GetAiProfileAsync(owner, token);
        if (profile.IsFailure || profile.Value.UserId != owner) {
            return ("disabled", false);
        }

        DateTime now = clock.GetUtcNow().UtcDateTime;
        bool trial = profile.Value.PremiumTrialStartedAtUtc <= now && profile.Value.PremiumTrialEndsAtUtc > now;
        UserPrivacyStateModel? consents = await privacy.GetAsync(owner, token);
        bool accepted = consents is { HealthAcceptedAtUtc: not null, AiAcceptedAtUtc: not null, WeeklyAnalysisAcceptedAtUtc: not null };
        bool expecting = accepted && unreserved is { } monday &&
            await ExpectingReportAsync(profile.Value, monday, now, token);
        if (!profile.Value.HasAssignedPremium && !trial) {
            return ("premium_required", expecting);
        }
        if (consents is null) {
            return ("disabled", false);
        }
        if (!accepted) {
            return ("consent_required", false);
        }
        return (profile.Value.HasAssignedPremium ? "available" : "trial", expecting);
    }

    private async Task<bool> ExpectingReportAsync(UserAiProfileModel profile, DateOnly monday, DateTime now, CancellationToken token) {
        // The local Monday can fall anywhere between Sunday and Tuesday UTC.
        if (DateOnly.FromDateTime(now).DayNumber - monday.DayNumber is < 6 or > 8) {
            return false;
        }
        var anchor = monday.AddDays(7).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        IReadOnlyList<AnalysisCoverage> intervals;
        try {
            intervals = await coverage.ReadCurrentCoverageAsync(profile.UserId, anchor.AddDays(-1), anchor.AddDays(1), token);
        } catch (AnalysisCoverageLimitException) {
            // The scheduler also defers ambiguous coverage. Keep existing history available.
            return false;
        }
        var week = WeeklyAnalysisPeriod.AwaitedWeek(monday, intervals, options.Admission(profile.UserId.Value), now);
        if (week is null) {
            return false;
        }
        DateTime? trial = profile.PremiumTrialStartedAtUtc is { } start && profile.PremiumTrialEndsAtUtc is { } end &&
            week.IsCoveredByTrial(start, end) ? start : null;
        return !await reports.HasReservationAsync(profile.UserId, monday, trial, token);
    }

    private async Task<int?> LoggedDaysAsync(UserId owner, AnalysisReadRow? trial, CancellationToken token) {
        if (trial is null) {
            return null;
        }
        if (AnalysisPayload.Evidence(trial.Facts) is { } evidence) {
            return evidence.LoggedDays;
        }
        DateTime now = clock.GetUtcNow().UtcDateTime;
        if (now <= trial.StartUtc || !LocalCalendar.TryResolve(trial.TimeZoneId, offsetMinutes: null, out TimeZoneInfo zone)) {
            return null;
        }
        IReadOnlyList<AnalysisMeal>? rows = await meals.ReadAsync(owner, trial.StartUtc, now < trial.EndUtc ? now : trial.EndUtc, token);
        return rows?.Select(row => LocalCalendar.DateAt(row.AtUtc, zone)).Distinct().Count();
    }
}
