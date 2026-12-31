using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalyses;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class WeeklyAnalysisHistoryTests {
    private static readonly DateTime Now = new(2027, 1, 4, 7, 0, 0, DateTimeKind.Utc);
    private static readonly DateOnly Monday = DateOnly.FromDateTime(Now.AddDays(-7));
    private readonly UserId _owner = UserId.New();
    private readonly IWeeklyAnalysisReader _reports = Substitute.For<IWeeklyAnalysisReader>();
    private readonly ICurrentUserAccessService _access = Substitute.For<ICurrentUserAccessService>();
    private readonly IWeeklyAnalysisOfferPolicy _offers = Substitute.For<IWeeklyAnalysisOfferPolicy>();
    private readonly IUserAiProfileReadService _profiles = Substitute.For<IUserAiProfileReadService>();
    private readonly IUserPrivacyStateReader _privacy = Substitute.For<IUserPrivacyStateReader>();
    private readonly IUserAnalysisCoverageReader _coverage = Substitute.For<IUserAnalysisCoverageReader>();
    private readonly IAnalysisMealReader _meals = Substitute.For<IAnalysisMealReader>();
    private readonly IUserDailyGoalsReadService _goals = Substitute.For<IUserDailyGoalsReadService>();
    private readonly TimeProvider _clock = Substitute.For<TimeProvider>();
    private readonly GetWeeklyAnalysesQueryHandler _handler;

    public WeeklyAnalysisHistoryTests() {
        _clock.GetUtcNow().Returns(new DateTimeOffset(Now));
        var snapshots = new TestReadSnapshot();
        var builder = new AnalysisSnapshotBuilder(_meals, _goals, snapshots, _clock);
        _handler = new GetWeeklyAnalysesQueryHandler(_reports, _access, builder,
            _clock, snapshots, _offers, _profiles, _privacy, _coverage,
            new WeeklyAnalysisOptions {
                EnabledFromUtc = new DateTimeOffset(Now.AddDays(-10)),
                AllEligibleUsers = true,
                AllEligibleFromUtc = new DateTimeOffset(Now.AddDays(-10)),
            });
        _offers.IsAvailable(_owner).Returns(returnThis: true);
        _coverage.ReadCurrentCoverageAsync(_owner, Now.Date.AddDays(-1), Now.Date.AddDays(1), CancellationToken.None)
            .Returns(Array.Empty<AnalysisCoverage>());
        _reports.HistoryAsync(_owner, before: null, CancellationToken.None).Returns(Array.Empty<AnalysisReadRow>());
        SetProfile(premium: true);
        SetConsents(health: true, ai: true, weekly: true);
    }

    [Theory]
    [InlineData(true, null, null, "available")]
    [InlineData(false, null, null, "premium_required")]
    [InlineData(false, -7, 0, "premium_required")]
    [InlineData(false, 1, 8, "premium_required")]
    [InlineData(false, 0, 7, "trial")]
    [InlineData(true, -2, 5, "available")]
    public async Task NoReservation_ShowsCurrentSetupWithoutCreatingAReport(
        bool premium, int? start, int? end, string expected) {
        SetProfile(premium, start, end);
        AnalysisHistory history = await HistoryAsync();
        Assert.Equal(expected, history.Availability);
        Assert.False(history.ExpectingReport);
        Assert.Null(history.Selected);
        Assert.Null(history.Trial);
        Assert.Null(history.TrialLoggedDays);
        Assert.Empty(history.Weeks);
    }

    [Fact]
    public async Task PendingTrial_LogsBothPartialDatesButCountsOnlyFullDaysInTheReservedZone() {
        AnalysisReadRow trial = SetTrial("Europe/Moscow");
        _reports.ForWeekAsync(_owner, Monday, CancellationToken.None)
            .Returns(SavedReport() with { Status = AnalysisStatus.LinkedToTrial, TrialReportId = trial.Id });
        // The two late UTC entries fall on the next local date, including the unfinished current date.
        AnalysisMeal[] meals = [Meal(trial.StartUtc), Meal(trial.StartUtc.AddHours(1)),
            .. Enumerable.Range(1, 6).SelectMany(day => new[] {
                Meal(trial.StartUtc.Date.AddDays(day).AddHours(-2)),
                Meal(trial.StartUtc.Date.AddDays(day).AddHours(-1)),
            })];
        _meals.ReadAsync(_owner, trial.StartUtc, Now, CancellationToken.None).Returns(meals);
        AnalysisHistory history = await HistoryAsync();
        Assert.NotNull(history.Trial);
        Assert.Multiple(
            () => Assert.Equal("trial", history.Availability),
            () => Assert.Equal("pending", history.Trial.Status),
            () => Assert.Equal(7, history.TrialLoggedDays),
            () => Assert.Equal(5, history.Trial.ComparableDays),
            () => Assert.Equal(history.Selected, history.Trial));
        await _meals.ReceivedWithAnyArgs(1).ReadAsync(default, default, default, default);
        await _goals.Received(1).GetDailyGoalsAsync(_owner, Arg.Is<IReadOnlyCollection<DateOnly>>(dates => dates.Count == 7),
            CancellationToken.None);
    }

    [Fact]
    public async Task PendingTrial_ArchivePageSkipsGoalComparison() {
        AnalysisReadRow trial = SetTrial("UTC");
        _meals.ReadAsync(_owner, trial.StartUtc, Now, CancellationToken.None).Returns(new[] {
            Meal(trial.StartUtc.AddDays(1)), Meal(trial.StartUtc.AddDays(1).AddHours(1)),
        });
        var query = new GetWeeklyAnalysesQuery(_owner.Value, Monday, Before: Monday.AddDays(-7));
        AnalysisHistory history = ResultAssert.Success(await _handler.Handle(query, CancellationToken.None));
        Assert.Equal(1, history.TrialLoggedDays);
        Assert.Null(history.Trial!.ComparableDays);
        await _goals.DidNotReceiveWithAnyArgs().GetDailyGoalsAsync(default, null!, default);
    }

    [Theory]
    [InlineData(-1, 0)]
    [InlineData(0, 1)]
    public async Task PendingTrial_CountsTheDateOnlyAtLocalMidnight(int seconds, int expected) {
        AnalysisReadRow trial = SetTrial("Europe/Moscow");
        DateTime midnight = Now.Date.AddHours(-3);
        DateTime now = midnight.AddSeconds(seconds);
        _clock.GetUtcNow().Returns(new DateTimeOffset(now));
        _meals.ReadAsync(_owner, trial.StartUtc, now, CancellationToken.None)
            .Returns(new[] { Meal(midnight.AddHours(-6)), Meal(midnight.AddHours(-3)) });
        AnalysisHistory history = await HistoryAsync();
        Assert.Equal(1, history.TrialLoggedDays);
        Assert.Equal(expected, history.Trial!.ComparableDays);
    }

    [Fact]
    public async Task PendingTrial_DoesNotCombineMetricsOrCountMealsAtTheSameTime() {
        AnalysisReadRow trial = SetTrial("UTC");
        DateTime start = trial.StartUtc;
        _meals.ReadAsync(_owner, start, Now, CancellationToken.None).Returns(new[] {
            Meal(start.AddDays(1)), Meal(start.AddDays(1).AddHours(1)),
            Meal(start.AddDays(2)), Meal(start.AddDays(2).AddHours(1)),
            Meal(start.AddDays(3), calories: null), Meal(start.AddDays(3).AddHours(1)),
            Meal(start.AddDays(4), protein: null), Meal(start.AddDays(4).AddHours(1)),
            Meal(start.AddDays(5)), Meal(start.AddDays(5)),
        });
        AnalysisHistory history = await HistoryAsync();
        Assert.Equal(5, history.TrialLoggedDays);
        Assert.Equal(3, history.Trial!.ComparableDays);
    }

    [Theory]
    [InlineData(true, 0)]
    [InlineData(false, null)]
    public async Task PendingTrial_RequiresHistoricalGoalsAndCurrentConsent(bool consent, int? expected) {
        AnalysisReadRow trial = SetTrial("UTC");
        SetConsents(health: true, ai: true, weekly: consent);
        _meals.ReadAsync(_owner, trial.StartUtc, Now, CancellationToken.None).Returns(new[] {
            Meal(trial.StartUtc.AddDays(1)), Meal(trial.StartUtc.AddDays(1).AddHours(1)),
        });
        _goals.GetDailyGoalsAsync(_owner, Arg.Any<IReadOnlyCollection<DateOnly>>(), CancellationToken.None)
            .Returns(new Dictionary<DateOnly, UserDailyGoals>());
        AnalysisHistory history = await HistoryAsync();
        Assert.Equal(1, history.TrialLoggedDays);
        Assert.Equal(expected, history.Trial!.ComparableDays);
        if (!consent) {
            await _goals.DidNotReceiveWithAnyArgs().GetDailyGoalsAsync(default, null!, default);
        }
    }

    [Theory]
    [InlineData(true, null)]
    [InlineData(false, 0)]
    public async Task PendingTrial_DistinguishesAnUnreadableDiaryFromAnEmptyOne(bool oversized, int? expected) {
        AnalysisReadRow trial = SetTrial("UTC");
        _meals.ReadAsync(_owner, trial.StartUtc, Now, CancellationToken.None)
            .Returns(oversized ? null : Array.Empty<AnalysisMeal>());
        AnalysisHistory history = await HistoryAsync();
        Assert.Equal(expected, history.TrialLoggedDays);
        Assert.Equal(expected, history.Trial!.ComparableDays);
        await _goals.DidNotReceiveWithAnyArgs().GetDailyGoalsAsync(default, null!, default);
    }

    [Theory]
    [InlineData(AnalysisStatus.Completed, null)]
    [InlineData(AnalysisStatus.InsufficientData, 3)]
    public async Task ArchivedTrial_UsesStoredEvidenceWithoutReadingTheDiary(AnalysisStatus status, int? expected) {
        AnalysisCoverageLevel level = status == AnalysisStatus.Completed ? AnalysisCoverageLevel.Limited : AnalysisCoverageLevel.InsufficientData;
        var evidence = new AnalysisEvidence(level, 6, 3, [new AnalysisMetricCoverage("kcal", 6, 3, 0, 10)], []);
        AnalysisReadRow trial = SavedReport() with {
            Trial = true,
            Status = status,
            Facts = AnalysisPayload.DisplayFacts(new PreparedAnalysis("v1", Now, evidence, Input: null)),
        };
        _reports.LatestTrialAsync(_owner, CancellationToken.None).Returns(trial);
        _reports.ForWeekAsync(_owner, Monday, CancellationToken.None)
            .Returns(SavedReport() with { Status = AnalysisStatus.LinkedToTrial, TrialReportId = trial.Id });
        AnalysisHistory history = await HistoryAsync();
        Assert.Equal(6, history.TrialLoggedDays);
        Assert.Equal(expected, history.Trial!.ComparableDays);
        Assert.Equal(history.Trial, history.Selected);
        await _meals.DidNotReceiveWithAnyArgs().ReadAsync(default, default, default, default);
        await _goals.DidNotReceiveWithAnyArgs().GetDailyGoalsAsync(default, null!, default);
    }

    [Theory]
    [InlineData("UTC", -48, 0, true)]
    [InlineData("UTC", -48, -1, false)]
    [InlineData("UTC", 0, 48, false)]
    [InlineData("America/Los_Angeles", -48, 48, false)]
    [InlineData("Europe/Moscow", -48, -3, true)]
    [InlineData("invalid/zone", -48, 48, false)]
    public async Task Waiting_UsesHistoricLocalCloseNotCurrentPlan(string zone, int startHour, int endHour, bool expecting) {
        SetProfile(premium: !expecting);
        SetCoverage(new AnalysisCoverage(Now.Date.AddHours(startHour), UntilUtc: null, zone, TrialStartUtc: null,
            HasPremiumRole: true, Now.Date.AddHours(endHour), ManualEndsAtUtc: null));
        AnalysisHistory history = await HistoryAsync();
        Assert.Equal(expecting, history.ExpectingReport);
        Assert.Null(history.Selected);
    }

    [Theory]
    [InlineData(-11, true)]
    [InlineData(7, true)]
    [InlineData(8, false)]
    [InlineData(168, false)]
    public async Task Waiting_OnlyOnTheLocalMondayAfterTheRequestedWeek(int hoursFromNow, bool expecting) {
        _clock.GetUtcNow().Returns(new DateTimeOffset(Now.AddHours(hoursFromNow)));
        SetCoverage(new AnalysisCoverage(Now.AddDays(-2), UntilUtc: null, "Asia/Tokyo", TrialStartUtc: null,
            HasPremiumRole: false, PremiumEndsAtUtc: null, Now.AddDays(1)));
        Assert.Equal(expecting, (await HistoryAsync()).ExpectingReport);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Waiting_DoesNotPromiseDeletedReportsOrTheirTrialReplacement(bool overlappingTrial) {
        SetProfile(premium: true, overlappingTrial ? -7 : null, overlappingTrial ? 0 : null);
        SetCoverage(new AnalysisCoverage(Now.AddDays(-10), UntilUtc: null, "UTC", TrialStartUtc: null,
            HasPremiumRole: true, PremiumEndsAtUtc: null, ManualEndsAtUtc: null));
        _reports.HasReservationAsync(_owner, Monday, overlappingTrial ? Now.AddDays(-7) : null, CancellationToken.None)
            .Returns(returnThis: true);
        Assert.False((await HistoryAsync()).ExpectingReport);
    }

    [Fact]
    public async Task Waiting_RequiresCurrentConsentAndNoVisibleReservation() {
        SetConsents(health: true, ai: true, weekly: false);
        Assert.False((await HistoryAsync()).ExpectingReport);
        SetConsents(health: true, ai: true, weekly: true);
        _reports.ForWeekAsync(_owner, Monday, CancellationToken.None).Returns(SavedReport() with { Status = AnalysisStatus.Pending });
        Assert.False((await HistoryAsync()).ExpectingReport);
        await _coverage.DidNotReceiveWithAnyArgs().ReadCurrentCoverageAsync(default, default, default, default);
    }

    [Fact]
    public async Task Waiting_AmbiguousCoveragePreservesOrdinaryHistory() {
        _coverage.ReadCurrentCoverageAsync(_owner, Now.Date.AddDays(-1), Now.Date.AddDays(1), CancellationToken.None)
            .Returns(Task.FromException<IReadOnlyList<AnalysisCoverage>>(new AnalysisCoverageLimitException()));
        AnalysisReadRow saved = SavedReport();
        _reports.HistoryAsync(_owner, before: null, CancellationToken.None).Returns(new[] { saved });
        AnalysisHistory history = await HistoryAsync();
        Assert.False(history.ExpectingReport);
        Assert.Equal(saved.Id, Assert.Single(history.Weeks).Id);
    }

    [Theory]
    [InlineData(AnalysisStatus.Failed, false, false, "unavailable", "failed")]
    [InlineData(AnalysisStatus.Failed, false, true, "unavailable", "input_limit")]
    [InlineData(AnalysisStatus.Failed, true, false, "input_changed", null)]
    [InlineData(AnalysisStatus.RetryScheduled, false, false, "processing", null)]
    [InlineData(AnalysisStatus.Processing, false, false, "processing", null)]
    public async Task FailureReason_OnlySuppliedForPermanentFailures(AnalysisStatus status, bool changed, bool oversized,
        string expectedStatus, string? reason) {
        _reports.ForWeekAsync(_owner, Monday, CancellationToken.None)
            .Returns(SavedReport() with { Status = status, InputChanged = changed, InputLimit = oversized });
        AnalysisSummary? selected = (await HistoryAsync()).Selected;
        Assert.Equal(expectedStatus, selected!.Status);
        Assert.Equal(reason, selected.FailureReason);
        Assert.Null(selected.ComparableDays);
        Assert.Null(selected.LoggedDays);
    }

    [Fact]
    public async Task Insufficient_ShowsSnapshotAndBestSingleMetricNotUnion() {
        var evidence = new AnalysisEvidence(AnalysisCoverageLevel.InsufficientData, 6, 5,
            [new AnalysisMetricCoverage("kcal", 6, 2, 0, 10), new AnalysisMetricCoverage("protein_g", 6, 3, 0, 10)], []);
        string facts = AnalysisPayload.DisplayFacts(new PreparedAnalysis("v1", Now, evidence, Input: null));
        AnalysisReadRow saved = SavedReport() with { Status = AnalysisStatus.InsufficientData, Facts = facts };
        _reports.ForWeekAsync(_owner, Monday, CancellationToken.None).Returns(saved);
        _reports.HistoryAsync(_owner, before: null, CancellationToken.None).Returns(new[] { saved });
        AnalysisHistory history = await HistoryAsync();
        Assert.Equal("insufficient", history.Selected!.Status);
        Assert.Equal(6, history.Selected.LoggedDays);
        Assert.Equal(3, history.Selected.ComparableDays);
        Assert.Equal(history.Selected, Assert.Single(history.Weeks));
    }

    [Theory]
    [InlineData(false, true, true)]
    [InlineData(true, false, true)]
    [InlineData(true, true, false)]
    public async Task MissingConsent_ExplainsHowToEnableWithoutHidingSavedHistory(bool health, bool ai, bool weekly) {
        SetConsents(health, ai, weekly);
        AnalysisReadRow saved = SavedReport();
        _reports.HistoryAsync(_owner, before: null, CancellationToken.None).Returns(new[] { saved });
        AnalysisHistory history = await HistoryAsync();
        Assert.Equal("consent_required", history.Availability);
        Assert.Equal(saved.Id, Assert.Single(history.Weeks).Id);
    }

    [Fact]
    public async Task PausedRollout_KeepsReadyReportAndSkipsSetupReads() {
        _offers.IsAvailable(_owner).Returns(returnThis: false);
        _reports.ForWeekAsync(_owner, Monday, CancellationToken.None).Returns(SavedReport());
        AnalysisHistory history = await HistoryAsync();
        Assert.Equal("disabled", history.Availability);
        Assert.Equal("ready", history.Selected!.Status);
        Assert.False(history.Selected.Viewed);
        await _profiles.DidNotReceiveWithAnyArgs().GetAiProfileAsync(default, default);
        await _privacy.DidNotReceiveWithAnyArgs().GetAsync(default, default);
    }

    [Fact]
    public async Task DeniedOwner_CannotReadSetupOrReports() {
        _access.EnsureCanAccessAsync(_owner, CancellationToken.None).Returns(UserErrors.NotFound());
        ResultAssert.Failure(await _handler.Handle(new GetWeeklyAnalysesQuery(_owner.Value, Monday, Before: null),
            CancellationToken.None), "User.NotFound");
        _offers.DidNotReceiveWithAnyArgs().IsAvailable(default);
        await _reports.DidNotReceiveWithAnyArgs().ForWeekAsync(default, default, default);
    }

    private async Task<AnalysisHistory> HistoryAsync() =>
        ResultAssert.Success(await _handler.Handle(new GetWeeklyAnalysesQuery(_owner.Value, Monday, Before: null), CancellationToken.None));

    private void SetCoverage(AnalysisCoverage window) =>
        _coverage.ReadCurrentCoverageAsync(_owner, Now.Date.AddDays(-1), Now.Date.AddDays(1), CancellationToken.None)
            .Returns(new[] { window });

    private AnalysisReadRow SetTrial(string zone) {
        SetProfile(premium: false, start: -6, end: 1);
        AnalysisReadRow trial = SavedReport() with {
            Trial = true,
            Status = AnalysisStatus.Pending,
            LocalStart = Monday.AddDays(1),
            StartUtc = Now.AddDays(-6),
            EndUtc = Now.AddDays(1),
            TimeZoneId = zone,
        };
        _reports.LatestTrialAsync(_owner, CancellationToken.None).Returns(trial);
        var goal = new UserDailyGoals(new UserCalorieSchedule(1800, CalorieCyclingEnabled: false, MondayCalories: null,
            TuesdayCalories: null, WednesdayCalories: null, ThursdayCalories: null, FridayCalories: null,
            SaturdayCalories: null, SundayCalories: null), 90, FatTarget: null, CarbTarget: null, FiberTarget: null,
            WaterGoal: null, HydrationGoal: null, StepGoal: null);
        _goals.GetDailyGoalsAsync(_owner, Arg.Any<IReadOnlyCollection<DateOnly>>(), CancellationToken.None)
            .Returns(call => call.Arg<IReadOnlyCollection<DateOnly>>().ToDictionary(date => date, _ => goal));
        return trial;
    }

    private static AnalysisMeal Meal(DateTime at, double? calories = 450, double? protein = 15) =>
        new(at, "Lunch", new AnalysisNutrients(calories, protein, Fat: null, Carbs: null, Fiber: null), []);

    private void SetProfile(bool premium, int? start = null, int? end = null) =>
        _profiles.GetAiProfileAsync(_owner, CancellationToken.None).Returns(Result.Success(new UserAiProfileModel(
            _owner, "ru", 0, 0, HasAcceptedAiConsent: true, premium, start.HasValue ? Now.AddDays(start.Value) : null,
            end.HasValue ? Now.AddDays(end.Value) : null)));

    private void SetConsents(bool health, bool ai, bool weekly) =>
        _privacy.GetAsync(_owner, CancellationToken.None).Returns(new UserPrivacyStateModel("v1",
            health ? Now : null, ai ? Now : null, MarketingAcceptedAtUtc: null, WeeklyAnalysisAcceptedAtUtc: weekly ? Now : null));

    private static AnalysisReadRow SavedReport() =>
        new(Guid.NewGuid(), Trial: false, AnalysisStatus.Completed, Monday, Now.Date.AddDays(-7), Now.Date, "UTC",
            ViewedAtUtc: null, TrialReportId: null, DataVersion: null, "ru", Facts: null, Result: null);
}
