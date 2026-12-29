using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalyses;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Tests;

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
    private readonly TimeProvider _clock = Substitute.For<TimeProvider>();
    private readonly GetWeeklyAnalysesQueryHandler _handler;

    public WeeklyAnalysisHistoryTests() {
        _clock.GetUtcNow().Returns(new DateTimeOffset(Now));
        _handler = new GetWeeklyAnalysesQueryHandler(_reports, _access, Substitute.For<IAnalysisMealReader>(),
            _clock, new TestReadSnapshot(), _offers, _profiles, _privacy, _coverage,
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
        Assert.Empty(history.Weeks);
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
