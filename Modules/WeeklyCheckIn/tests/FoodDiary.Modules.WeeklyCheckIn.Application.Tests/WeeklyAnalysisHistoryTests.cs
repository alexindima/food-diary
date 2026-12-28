using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalyses;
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
    private readonly GetWeeklyAnalysesQueryHandler _handler;

    public WeeklyAnalysisHistoryTests() {
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(Now));
        _handler = new GetWeeklyAnalysesQueryHandler(_reports, _access, Substitute.For<IAnalysisMealReader>(),
            clock, new TestReadSnapshot(), _offers, _profiles, _privacy);
        _offers.IsAvailable(_owner).Returns(returnThis: true);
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
        Assert.Null(history.Selected);
        Assert.Null(history.Trial);
        Assert.Empty(history.Weeks);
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
