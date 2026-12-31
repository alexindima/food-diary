using FoodDiary.Mediator;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Common;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Models;
using FoodDiary.Modules.Dashboard.Application.Common;
using FoodDiary.Modules.Dashboard.Application.Models;
using FoodDiary.Modules.Dashboard.Application.Services;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using Microsoft.Extensions.Logging.Abstractions;

namespace FoodDiary.Modules.Dashboard.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class DashboardComparisonTests {
    private static readonly DateTime Current = new(2026, 3, 9, 0, 0, 0, DateTimeKind.Utc);
    private static readonly DateTime PreviousStartUtc = new(2026, 3, 2, 8, 0, 0, DateTimeKind.Utc);
    private static readonly DateTime CurrentStartUtc = new(2026, 3, 9, 7, 0, 0, DateTimeKind.Utc);
    private readonly UserId _owner = UserId.New();
    private readonly IDashboardStatisticsReadService _statistics = Substitute.For<IDashboardStatisticsReadService>();
    private readonly IDashboardPeriodMetricsReadService _metrics = Substitute.For<IDashboardPeriodMetricsReadService>();

    [Theory]
    [InlineData(0)]
    [InlineData(3)]
    [InlineData(7)]
    public async Task Comparison_UsesLocalDaysAcrossDstAndCountsLoggedZero(int tracked) {
        DashboardStatisticsBucketReadModel[] days = [.. Enumerable.Range(0, 7).Select(index => {
            DateTime start = PreviousStartUtc.AddDays(index);
            bool logged = index < tracked;
            double amount = logged && index != 0 ? 12 : 0;
            return new DashboardStatisticsBucketReadModel(start, start, amount * 100, 0, 0, 0, 0,
                amount, amount * 2, amount * 3, amount * 4, MealCount: logged ? 2 : 0);
        })];
        ConfigureStatistics();
        _statistics.GetStatisticsAsync(_owner, PreviousStartUtc, CurrentStartUtc.AddTicks(-1), 1,
            Arg.Any<CancellationToken>(), Arg.Is<TimeZoneInfo?>(zone => zone != null && zone.Id == "America/Los_Angeles"))
            .Returns(Result.Success<IReadOnlyList<DashboardStatisticsBucketReadModel>>(days));

        DashboardSnapshotModel snapshot = ResultAssert.Success(await BuildAsync(Current, 7));
        DashboardComparisonModel comparison = Assert.IsType<DashboardComparisonModel>(snapshot.Comparison);

        Assert.Equal(new DateOnly(2026, 3, 2), comparison.PreviousFrom);
        Assert.Equal(new DateOnly(2026, 3, 8), comparison.PreviousTo);
        Assert.Equal(7, comparison.Days.Count);
        Assert.Equal(comparison.PreviousTo, comparison.Days[^1].CalendarDate);
        Assert.Equal(tracked, comparison.Days.Count(day => day.HasMeals));
        Assert.Equal(tracked > 0, comparison.Days[0].HasMeals);
        Assert.Equal(0, comparison.Days[0].Calories);
        double? Expected(double amount) => tracked == 0 ? null : amount * (tracked - 1) / tracked;
        Assert.Equal(Expected(12), comparison.AverageProteins);
        Assert.Equal(Expected(24), comparison.AverageFats);
        Assert.Equal(Expected(36), comparison.AverageCarbs);
        Assert.Equal(Expected(48), comparison.AverageFiber);
        Assert.Empty(_metrics.ReceivedCalls());
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(false, true)]
    [InlineData(true, false)]
    [InlineData(true, true)]
    public async Task SingleDay_UsesOneWeeklyReadAndPreservesNutritionQualityByDay(bool previousIncomplete, bool currentIncomplete) {
        DateTime yesterday = PreviousStartUtc.AddDays(6);
        IMealNutritionStatisticsReadService meals = Substitute.For<IMealNutritionStatisticsReadService>();
        meals.GetStatisticsAsync(_owner, PreviousStartUtc.AddDays(1), CurrentStartUtc.AddDays(1).AddTicks(-1), 1,
                Arg.Any<CancellationToken>(), Arg.Any<TimeZoneInfo?>())
            .Returns(Result.Success<IReadOnlyList<MealNutritionStatisticsBucket>>([
                new(yesterday.AddDays(-1), yesterday.AddTicks(-1), 2000, 0, 0, 0, 0, TotalProteins: 150, TrackedDayCount: 1),
                new(yesterday, CurrentStartUtc.AddTicks(-1), 1500, 0, 0, 0, 0, TotalProteins: 90, TrackedDayCount: 1) {
                    HasIncompleteCaloriesOrMacros = previousIncomplete,
                },
                new(CurrentStartUtc, CurrentStartUtc.AddDays(1).AddTicks(-1), 1800, 0, 0, 0, 0, TotalProteins: 120, TrackedDayCount: 1) {
                    HasIncompleteCaloriesOrMacros = currentIncomplete,
                },
            ]));

        DashboardSnapshotModel snapshot = ResultAssert.Success(await BuildAsync(Current, 1, reader: new DashboardStatisticsReadService(meals)));
        DashboardComparisonModel comparison = Assert.IsType<DashboardComparisonModel>(snapshot.Comparison);

        Assert.Single(meals.ReceivedCalls());
        Assert.Equal(120, snapshot.Statistics.AverageProteins);
        Assert.Equal(90, comparison.AverageProteins);
        Assert.Equal(new DashboardComparisonDayModel(new DateOnly(2026, 3, 8), 1500, HasMeals: true,
            HasIncompleteCaloriesOrMacros: previousIncomplete), Assert.Single(comparison.Days));
        Assert.Collection(snapshot.WeeklyCalories,
            day => Assert.False(day.HasIncompleteCaloriesOrMacros),
            day => Assert.Equal(previousIncomplete, day.HasIncompleteCaloriesOrMacros),
            day => Assert.Equal(currentIncomplete, day.HasIncompleteCaloriesOrMacros));
    }

    [Fact]
    public async Task MetricsOnly_UsesTwoFullPeriodsWithoutNutritionRead() {
        var current = new DashboardPeriodMetricsModel(new DashboardPeriodMetricModel(79.7, 7), Waist: null, Hydration: null, Fasting: null);
        var previous = new DashboardPeriodMetricsModel(Weight: null, Waist: null, Hydration: null, Fasting: null);
        _metrics.GetAsync(_owner, Current.AddDays(-366), Current, Current.AddDays(365), Arg.Any<TimeZoneInfo>(),
            includeWeight: true, includeWaist: false, includeHydration: false, includeFasting: false, Arg.Any<CancellationToken>())
            .Returns((current, previous));

        DashboardSnapshotModel snapshot = ResultAssert.Success(await BuildAsync(Current, 366, statistics: false));
        DashboardComparisonModel comparison = Assert.IsType<DashboardComparisonModel>(snapshot.Comparison);

        Assert.Equal(current, comparison.CurrentMetrics);
        Assert.Equal(previous, comparison.PreviousMetrics);
        Assert.Empty(snapshot.WeeklyCalories);
        Assert.Empty(comparison.Days);
        Assert.Null(comparison.AverageProteins);
        Assert.Empty(_statistics.ReceivedCalls());
    }

    [Fact]
    public async Task ComparisonDisabled_OnlyReadsSelectedPeriod() {
        ConfigureStatistics();
        DashboardSnapshotModel snapshot = ResultAssert.Success(await BuildAsync(Current, 7, compare: false));

        Assert.Null(snapshot.Comparison);
        await _statistics.Received(2).GetStatisticsAsync(_owner, CurrentStartUtc, Arg.Any<DateTime>(), Arg.Any<int>(),
            Arg.Any<CancellationToken>(), Arg.Any<TimeZoneInfo?>());
        await _statistics.DidNotReceive().GetStatisticsAsync(_owner, PreviousStartUtc, Arg.Any<DateTime>(), Arg.Any<int>(),
            Arg.Any<CancellationToken>(), Arg.Any<TimeZoneInfo?>());
        Assert.Empty(_metrics.ReceivedCalls());
    }

    [Fact]
    public async Task PreviousStatisticsFailure_DoesNotReturnAnEmptyComparison() {
        ConfigureStatistics();
        var error = new Error("Statistics.Unavailable", "Statistics unavailable.");
        _statistics.GetStatisticsAsync(_owner, PreviousStartUtc, CurrentStartUtc.AddTicks(-1), 1,
            Arg.Any<CancellationToken>(), Arg.Any<TimeZoneInfo?>())
            .Returns(Result.Failure<IReadOnlyList<DashboardStatisticsBucketReadModel>>(error));

        Result<DashboardSnapshotModel> result = await BuildAsync(Current, 7);

        Assert.Equal(error, ResultAssert.Failure(result));
        Assert.Empty(_metrics.ReceivedCalls());
    }

    [Fact]
    public async Task PreviousRangeUnderflows_RejectsBeforeReadingSections() {
        Result<DashboardSnapshotModel> result = await BuildAsync(new DateTime(1, 1, 10), 14);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Empty(_statistics.ReceivedCalls());
        Assert.Empty(_metrics.ReceivedCalls());
    }

    private void ConfigureStatistics() =>
        _statistics.GetStatisticsAsync(_owner, Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<int>(),
            Arg.Any<CancellationToken>(), Arg.Any<TimeZoneInfo?>())
            .Returns(Result.Success<IReadOnlyList<DashboardStatisticsBucketReadModel>>([]));

    private Task<Result<DashboardSnapshotModel>> BuildAsync(DateTime date, int days, bool statistics = true, bool compare = true,
        IDashboardStatisticsReadService? reader = null) {
        IDashboardBodyReadService body = Substitute.For<IDashboardBodyReadService>();
        body.GetBodyAsync(_owner, Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<DateTime>(), 1,
            includeWeight: !statistics, includeWaist: false, includeHydration: false, Arg.Any<CancellationToken>(), Arg.Any<DashboardCalendarRange?>())
            .Returns(new DashboardBodyReadModel([], [], [], [], 0));
        var read = new ComposedDashboardReadService(reader ?? _statistics, body, Substitute.For<IDashboardMealsReadService>(), _metrics);
        var builder = new DashboardSnapshotBuilder(Substitute.For<ISender>(), Substitute.For<IDashboardUserContextService>(),
            read, NullLogger<DashboardSnapshotBuilder>.Instance);
        var sections = new DashboardSnapshotSections(IncludeStatistics: statistics, IncludeMeals: false, IncludeWeight: !statistics,
            IncludeWaist: false, IncludeHydration: false, IncludeFasting: false, IncludeAdvice: false, IncludeLayout: false,
            IncludeExercise: false, IncludeTdee: false, IncludeCycle: false, ComparePrevious: compare);
        var profile = new DashboardUserContextModel(_owner.Value, DashboardLayoutJson: null,
            DesiredWeightKg: null, DesiredWaistCm: null, HydrationGoal: null, WaterGoal: null, ProteinTarget: null,
            FatTarget: null, CarbTarget: null, FiberTarget: null, CalorieSchedule: default);
        return builder.BuildAsync(new DashboardSnapshotRequest(_owner.Value, date, date.AddDays(days - 1), "en", 7, 1, 10,
            sections, UserContext: profile, TimeZoneId: "America/Los_Angeles", ForDietologist: true));
    }
}
