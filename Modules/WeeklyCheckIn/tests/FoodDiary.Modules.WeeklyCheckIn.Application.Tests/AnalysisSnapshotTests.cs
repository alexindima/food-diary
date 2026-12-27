using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Tests;

public sealed class AnalysisSnapshotTests {
    private static readonly DateTime Start = new(2026, 12, 16, 14, 0, 0, DateTimeKind.Utc);
    private readonly UserId _owner = UserId.New();
    private readonly IAnalysisMealReader _meals = Substitute.For<IAnalysisMealReader>();
    private readonly IUserDailyGoalsReadService _goals = Substitute.For<IUserDailyGoalsReadService>();

    [Fact]
    public async Task Trial_UsesLocalTimeAndExcludesBothPartialDatesFromDailyTargets() {
        WeeklyAnalysisPeriod period = WeeklyAnalysisPeriod.Trial(Start, Start.AddDays(7), "Asia/Kathmandu")!;
        AnalysisMeal[] rows = [Entry(Start), Entry(Start.AddHours(5)), Entry(Start.AddHours(6), fiber: null),
            Entry(period.EndUtc.AddSeconds(-1))];
        _meals.ReadAsync(_owner, Start, period.EndUtc, CancellationToken.None).Returns(rows);
        _goals.GetDailyGoalsAsync(_owner, Arg.Any<IReadOnlyCollection<DateOnly>>(), CancellationToken.None)
            .Returns(call => call.Arg<IReadOnlyCollection<DateOnly>>().ToDictionary(date => date, _ => Goal(1700)));
        AnalysisSnapshot? snapshot = await Builder().ReadAsync(_owner, period, includePrevious: false, CancellationToken.None);
        Assert.NotNull(snapshot);
        Assert.Equal(8, snapshot.Days.Count);
        Assert.True(snapshot.Days[0].Partial);
        Assert.Null(snapshot.Days[0].Goal);
        Assert.Equal(new TimeOnly(19, 45), Assert.Single(snapshot.Days[0].Meals).Time);
        Assert.True(snapshot.Days[^1].Partial);
        Assert.Null(snapshot.Days[^1].Goal);
        Assert.Single(snapshot.Days[^1].Meals);
        Assert.False(snapshot.Days[1].Partial);
        Assert.Equal(1700, snapshot.Days[1].Goal!.Calories);
        Assert.Equal(400, snapshot.Days[1].Recorded!.Calories);
        Assert.Null(snapshot.Days[1].Recorded!.Fiber);
        Assert.Null(snapshot.Days[2].Recorded);
        Assert.Empty(snapshot.Previous);
    }

    [Fact]
    public async Task Week_UsesOneDatedGoalLookupAcrossBothWeeksWithoutBackfillingMissingDays() {
        var monday = new DateOnly(2026, 12, 14);
        WeeklyAnalysisPeriod week = WeeklyAnalysisPeriod.Week(monday, "UTC")!;
        var timeline = new UserGoalTimeline([
            new UserGoalVersion(1, monday.AddDays(1), Goal(1900)),
            new UserGoalVersion(2, monday.AddDays(3), Goal(2200)),
        ]);
        AnalysisMeal[] rows = [.. Enumerable.Range(0, 6).Select(i => Entry(week.StartUtc.AddDays(i)))];
        _meals.ReadAsync(_owner, week.StartUtc, week.EndUtc, CancellationToken.None).Returns(rows);
        _meals.ReadAsync(_owner, week.StartUtc.AddDays(-7), week.StartUtc, CancellationToken.None).Returns(Array.Empty<AnalysisMeal>());
        _goals.GetDailyGoalsAsync(_owner, Arg.Any<IReadOnlyCollection<DateOnly>>(), CancellationToken.None).Returns(call =>
            call.Arg<IReadOnlyCollection<DateOnly>>().Where(d => timeline.GetGoalsForDate(d) is not null)
                .ToDictionary(d => d, d => timeline.GetGoalsForDate(d)!));

        AnalysisSnapshot? snapshot = await Builder().ReadAsync(_owner, week, includePrevious: true, CancellationToken.None);
        Assert.NotNull(snapshot);
        Assert.Equal(7, snapshot.Previous.Count);
        Assert.Null(snapshot.Days[0].Goal);
        Assert.Equal(1900, snapshot.Days[2].Goal!.Calories);
        Assert.Equal(2200, snapshot.Days[3].Goal!.Calories);
        Assert.Equal(1800, snapshot.Days[5].Goal!.Calories);
        Assert.Equal(90, snapshot.Days[5].Goal!.Protein);
        await _goals.Received(1).GetDailyGoalsAsync(_owner, Arg.Is<IReadOnlyCollection<DateOnly>>(dates => dates.Count == 14),
            CancellationToken.None);
    }

    private AnalysisSnapshotBuilder Builder() => new(_meals, _goals, new TestReadSnapshot(), TimeProvider.System);

    private static AnalysisMeal Entry(DateTime at, double? fiber = 3) =>
        new(at, "Lunch", new AnalysisNutrients(200, 10, 4, 30, fiber), []);

    private static UserDailyGoals Goal(double calories) => new(
        new UserCalorieSchedule(calories, CalorieCyclingEnabled: true, MondayCalories: null, TuesdayCalories: null,
            WednesdayCalories: null, ThursdayCalories: null, FridayCalories: null, SaturdayCalories: 1800, SundayCalories: null),
        100, 80, 220, 25, WaterGoal: null, HydrationGoal: null, StepGoal: null, ScaleMacrosWithCalories: true);
}
