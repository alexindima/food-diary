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
    IWeeklyAnalysisOfferPolicy offers, IUserAiProfileReadService profiles, IUserPrivacyStateReader privacy)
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
        AnalysisReadRow? trial = await reports.LatestTrialAsync(user.Value, token);
        if (selected?.TrialReportId is { } linked) {
            selected = trial?.Id == linked ? trial : await reports.FindReportAsync(user.Value, linked, token);
        }
        IReadOnlyList<AnalysisReadRow> rows = await reports.HistoryAsync(user.Value, query.Before, token);
        return Result.Success(new AnalysisHistory(selected is null ? null : AnalysisSummary.From(selected),
            trial is null ? null : AnalysisSummary.From(trial), await LoggedDaysAsync(user.Value, trial, token),
            [.. rows.Take(10).Select(AnalysisSummary.From)], rows.Count > 10 ? rows[9].LocalStart : null,
            await AvailabilityAsync(user.Value, token)));
    }

    // Current setup guides the next report. Previously earned reports keep their own status and access.
    private async Task<string> AvailabilityAsync(UserId owner, CancellationToken token) {
        if (!offers.IsAvailable(owner)) {
            return "disabled";
        }

        Result<UserAiProfileModel> profile = await profiles.GetAiProfileAsync(owner, token);
        if (profile.IsFailure || profile.Value.UserId != owner) {
            return "disabled";
        }

        DateTime now = clock.GetUtcNow().UtcDateTime;
        bool trial = profile.Value.PremiumTrialStartedAtUtc <= now && profile.Value.PremiumTrialEndsAtUtc > now;
        if (!profile.Value.HasAssignedPremium && !trial) {
            return "premium_required";
        }

        UserPrivacyStateModel? consents = await privacy.GetAsync(owner, token);
        if (consents is null) {
            return "disabled";
        }
        if (consents.HealthAcceptedAtUtc is null || consents.AiAcceptedAtUtc is null || consents.WeeklyAnalysisAcceptedAtUtc is null) {
            return "consent_required";
        }
        return profile.Value.HasAssignedPremium ? "available" : "trial";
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
