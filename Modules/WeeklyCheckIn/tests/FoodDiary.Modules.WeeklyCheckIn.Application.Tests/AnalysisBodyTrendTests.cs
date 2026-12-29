using FoodDiary.Mediator;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Queries.ReadWaistEntries;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Queries.ReadWeightEntries;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalysis;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Tests;

public sealed class AnalysisBodyTrendTests {
    private static readonly DateOnly Start = new(2026, 10, 5);
    private static readonly DateTime Close = new(2026, 11, 2, 8, 0, 0, DateTimeKind.Utc);
    private readonly UserId _owner = UserId.New();
    private readonly IWeeklyAnalysisReader _reports = Substitute.For<IWeeklyAnalysisReader>();
    private readonly ICurrentUserAccessService _access = Substitute.For<ICurrentUserAccessService>();
    private readonly IUserBodyMetricGoalReader _goals = Substitute.For<IUserBodyMetricGoalReader>();
    private readonly ISender _sender = Substitute.For<ISender>();
    private readonly GetWeeklyAnalysisQueryHandler _handler;
    private readonly AnalysisReadRow _saved = new(Guid.NewGuid(), Trial: false, AnalysisStatus.Completed,
        Start.AddDays(21), Close.AddDays(-7).AddHours(-1), Close, "America/Los_Angeles", ViewedAtUtc: null,
        TrialReportId: null, DataVersion: null, "en", Facts: null,
        Result: """{"summary":"Saved","strengths":[],"observations":[],"recommendations":[],"weeklyFocus":null}""");

    public AnalysisBodyTrendTests() {
        var snapshot = new TestReadSnapshot();
        var builder = new AnalysisSnapshotBuilder(Substitute.For<IAnalysisMealReader>(), Substitute.For<IUserDailyGoalsReadService>(),
            snapshot, TimeProvider.System);
        _handler = new GetWeeklyAnalysisQueryHandler(_reports, _access, builder, snapshot, _goals, _sender);
        _goals.ReadAtCloseAsync(_owner, Close, CancellationToken.None).Returns(new BodyMetricGoals(70, TargetWaistCm: null));
        SetMeasurements([], []);
    }

    [Fact]
    public async Task LocalDayWindow_UsesReportZoneAcrossDstAndCountsOnlyObservedDays() {
        SetMeasurements([Weight(27, 74.51), Weight(0, 76.2), Weight(6, 76.25), Weight(8, 77), Weight(21, 74.3),
                Weight(-1, 76), Weight(28, 73), Weight(10, 80) with { UserId = Guid.NewGuid() }],
            [Waist(8, 86), Waist(9, 85), Waist(14, 85.5)]);
        AnalysisReport report = await ReadAsync(_saved);
        AnalysisBodyTrend trend = Assert.IsType<AnalysisBodyTrend>(report.BodyTrend);
        Assert.Equal(Start, trend.LocalStart);
        Assert.Equal(Start.AddDays(27), trend.LocalEnd);
        Assert.Equal(new AnalysisBodyMetric(74.51, trend.LocalEnd, 5, Start, Start.AddDays(21),
            76.23, 74.41, 2, 2, -1.82, 70), trend.Weight);
        Assert.Equal(new AnalysisBodyMetric(85.5, Start.AddDays(14), 3, Start.AddDays(7), Start.AddDays(14),
            85.5, 85.5, 2, 1, 0, Target: null), trend.Waist);
        await _goals.Received(1).ReadAtCloseAsync(_owner, Close, CancellationToken.None);
        await _sender.Received(1).Send(new ReadWeightEntriesQuery(_owner, Day(0), Day(27), 28, Descending: false), CancellationToken.None);
        await _sender.Received(1).Send(new ReadWaistEntriesQuery(_owner, Day(0), Day(27), 28, Descending: false), CancellationToken.None);
    }

    [Fact]
    public async Task Trial_UsesFinalPartialCalendarDateAndGoalAtExactClose() {
        DateTime end = Day(26).AddHours(23);
        _goals.ReadAtCloseAsync(_owner, end, CancellationToken.None).Returns(new BodyMetricGoals(TargetWeightKg: null, 82));
        SetMeasurements([], [Waist(27, 85), Waist(28, 84)]);
        AnalysisReport report = await ReadAsync(_saved with {
            Trial = true,
            LocalStart = Start.AddDays(20),
            StartUtc = end.AddDays(-7),
            EndUtc = end,
            TimeZoneId = "Asia/Kathmandu",
        });
        AnalysisBodyTrend trend = Assert.IsType<AnalysisBodyTrend>(report.BodyTrend);
        Assert.Equal(Start, trend.LocalStart);
        Assert.Equal(report.Period.LocalEnd, trend.LocalEnd);
        Assert.Null(trend.Weight);
        Assert.Equal(new AnalysisBodyMetric(85, Start.AddDays(27), 1, Start.AddDays(21), Start.AddDays(21),
            85, 85, 1, 1, Change: null, 82), trend.Waist);
    }

    [Fact]
    public async Task SingleMeasuredWeek_NeverImpliesAChangeAndDeletedMeasurementsDisappear() {
        SetMeasurements([Weight(4, 73), Weight(6, 72)], []);
        AnalysisReport first = await ReadAsync(_saved);
        Assert.Equal(2, first.BodyTrend!.Weight!.Samples);
        Assert.Equal(72.5, first.BodyTrend.Weight.LastWeekAverage);
        Assert.Null(first.BodyTrend.Weight.Change);
        Assert.Null(first.BodyTrend.Waist);
        SetMeasurements([], []);
        AnalysisReport refreshed = await ReadAsync(_saved);
        Assert.Null(refreshed.BodyTrend);
        Assert.Equal(first.Summary, refreshed.Summary);
        Assert.False(refreshed.DiaryChanged);
    }

    [Fact]
    public async Task MissingHealthPermission_KeepsSavedReportWithoutReadingMeasurements() {
        _goals.ReadAtCloseAsync(_owner, Close, CancellationToken.None).Returns((BodyMetricGoals?)null);
        AnalysisReport report = await ReadAsync(_saved);
        Assert.Equal("Saved", report.Summary);
        Assert.Null(report.BodyTrend);
        Assert.Empty(_sender.ReceivedCalls());
    }

    [Theory]
    [InlineData(AnalysisStatus.Pending)]
    [InlineData(AnalysisStatus.InsufficientData)]
    [InlineData(AnalysisStatus.Failed)]
    [InlineData(AnalysisStatus.Completed)]
    public async Task MissingVerifiedReport_DoesNotReadHealthData(AnalysisStatus status) {
        AnalysisReport report = await ReadAsync(_saved with { Status = status, Result = null });
        Assert.Null(report.BodyTrend);
        Assert.Empty(_goals.ReceivedCalls());
        Assert.Empty(_sender.ReceivedCalls());
    }

    [Fact]
    public async Task UnknownOwnerOrMissingReport_DoesNotReadHealthData() {
        var query = new GetWeeklyAnalysisQuery(_owner.Value, _saved.Id);
        ResultAssert.Failure(await _handler.Handle(query, CancellationToken.None), "WeeklyAnalysis.NotFound");
        _access.EnsureCanAccessAsync(_owner, CancellationToken.None).Returns(UserErrors.NotFound());
        ResultAssert.Failure(await _handler.Handle(query, CancellationToken.None), "User.NotFound");
        Assert.Empty(_goals.ReceivedCalls());
        Assert.Empty(_sender.ReceivedCalls());
    }

    [Fact]
    public async Task QualityReadsAmountsFromFrozenEvidenceAndRemainsOptionalForLegacyReports() {
        Assert.Null((await ReadAsync(_saved)).Quality);
        const string saved = """
            {"summary":"Saved","strengths":[],"observations":[],"recommendations":[],"weeklyFocus":null,
             "quality":[{"title":"Lunch","description":"Try vegetables","suggestedFoods":["peas"],"targetDays":null}]}
            """;
        const string facts = """
            {"evidence":{"level":"Full","loggedDays":6,"comparableDays":5,"metrics":[],"facts":[
             {"id":"f1","kind":"micronutrient","period":"current","days":[1,3,5,6],"metric":"calcium_mg","value":500,"reference":1300}]}}
            """;
        AnalysisReport report = await ReadAsync(_saved with { Result = saved, Facts = facts });
        AnalysisQuality quality = Assert.IsType<AnalysisQuality>(report.Quality);
        Assert.Equal("Lunch", Assert.Single(quality.Ideas).Title);
        Assert.Equal(new AnalysisNutrient("calcium_mg", 500, 1300, 4), Assert.Single(quality.Nutrients));
        Assert.Empty(report.Comparisons);
    }

    private async Task<AnalysisReport> ReadAsync(AnalysisReadRow row) {
        _reports.FindReportAsync(_owner, row.Id, CancellationToken.None).Returns(row);
        return ResultAssert.Success(await _handler.Handle(new GetWeeklyAnalysisQuery(_owner.Value, row.Id), CancellationToken.None));
    }

    private void SetMeasurements(IReadOnlyList<WeightEntryModel> weights, IReadOnlyList<WaistEntryModel> waists) {
        _sender.Send(Arg.Any<ReadWeightEntriesQuery>(), CancellationToken.None).Returns(weights);
        _sender.Send(Arg.Any<ReadWaistEntriesQuery>(), CancellationToken.None).Returns(waists);
    }

    private static DateTime Day(int offset) => Start.AddDays(offset).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
    private WeightEntryModel Weight(int offset, double value) => new(Guid.NewGuid(), _owner.Value, Day(offset), value);
    private WaistEntryModel Waist(int offset, double value) => new(Guid.NewGuid(), _owner.Value, Day(offset), value);
}
