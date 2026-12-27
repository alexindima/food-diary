using System.Globalization;
using FoodDiary.Mediator;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Queries.ReadWaistSummaries;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Queries.ReadWeightSummaries;
using FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationTimeBands;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadMealNutritionStatistics;
using FoodDiary.Modules.Statistics.Application.Models;
using FoodDiary.Modules.Statistics.Application.Queries.GetStatisticsSummary;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Statistics.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class StatisticsCalendarDateTests {
    [Theory]
    [InlineData(false, 2258d, null)]
    [InlineData(true, null, null)]
    [InlineData(true, 0d, 0d)]
    [InlineData(true, 2258d, 2258d)]
    public async Task DailySummary_DistinguishesClearedBaseFromScheduledZero(bool cycling, double? dayOverride, double? expected) {
        var owner = UserId.New();
        var day = new DateOnly(2026, 12, 24);
        var start = day.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        DateTime end = start.AddDays(1).AddTicks(-1);
        var schedule = new UserCalorieSchedule(0, cycling, MondayCalories: null, TuesdayCalories: null,
            WednesdayCalories: null, ThursdayCalories: dayOverride, FridayCalories: null, SaturdayCalories: null, SundayCalories: null);
        var goals = new UserDailyGoals(schedule, 220, 75, 113, 13, 4108, HydrationGoal: null, StepGoal: null);
        var profile = new UserDashboardProfileModel(owner.Value, DashboardLayoutJson: null, DesiredWeightKg: null,
            DesiredWaistCm: null, HydrationGoal: null, WaterGoal: null, ProteinTarget: null, FatTarget: null,
            CarbTarget: null, FiberTarget: null, CalorieSchedule: default, GoalHistory: new UserGoalTimeline([new(1, day, goals)]));
        IUserDashboardProfileReadService profiles = Substitute.For<IUserDashboardProfileReadService>();
        profiles.GetDashboardProfileAsync(owner, Arg.Any<CancellationToken>(), day, day).Returns(Result.Success(profile));
        ISender sender = Substitute.For<ISender>();
        sender.Send(Arg.Any<ReadMealNutritionStatisticsQuery>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success<IReadOnlyList<MealNutritionStatisticsBucket>>([
                new(start, end, 0, 0, 0, 0, 0, MealCount: 1, TrackedDayCount: 1),
            ]));
        sender.Send(Arg.Any<ReadHydrationTimeBandsQuery>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<DateOnly, IReadOnlyList<long>>());
        var handler = new GetStatisticsSummaryQueryHandler(sender, Substitute.For<ICurrentUserAccessService>(), new TestReadSnapshot(), profiles);
        var query = new GetStatisticsSummaryQuery(owner.Value, start, end, 1, day, day, "UTC");

        StatisticsSummaryModel summary = ResultAssert.Success(await handler.Handle(query, CancellationToken.None));
        StatisticsDayModel point = Assert.Single(summary.Days);
        AggregatedStatisticsModel nutrition = Assert.Single(summary.Nutrition);
        Assert.Multiple(
            () => Assert.Equal(expected, point.CalorieGoal),
            () => Assert.Equal(220, point.ProteinGoal),
            () => Assert.Equal(0, nutrition.TotalCalories),
            () => Assert.Equal(1, nutrition.TrackedDayCount));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task DailySummary_RequiresTheOwnersProfileBeforeReadingWater(bool readFailed) {
        var owner = UserId.New();
        var date = new DateOnly(2026, 10, 25);
        var start = date.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        DateTime end = start.AddDays(1).AddTicks(-1);
        var query = new GetStatisticsSummaryQuery(owner.Value, start, end, 1, date, date, "UTC");
        var otherProfile = new UserDashboardProfileModel(Guid.NewGuid(), DashboardLayoutJson: null, DesiredWeightKg: null,
            DesiredWaistCm: null, HydrationGoal: null, WaterGoal: null, ProteinTarget: null, FatTarget: null,
            CarbTarget: null, FiberTarget: null, CalorieSchedule: default);
        IUserDashboardProfileReadService profiles = Substitute.For<IUserDashboardProfileReadService>();
        profiles.GetDashboardProfileAsync(owner, Arg.Any<CancellationToken>(), date, date).Returns(readFailed
            ? Result.Failure<UserDashboardProfileModel>(new Error("Profile.Unavailable", "Dated goals unavailable."))
            : Result.Success(otherProfile));
        ISender sender = Substitute.For<ISender>();
        sender.Send(Arg.Any<ReadMealNutritionStatisticsQuery>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success<IReadOnlyList<MealNutritionStatisticsBucket>>([new(start, end, 0, 0, 0, 0, 0)]));
        var handler = new GetStatisticsSummaryQueryHandler(sender, Substitute.For<ICurrentUserAccessService>(), new TestReadSnapshot(), profiles);

        ResultAssert.Failure(await handler.Handle(query, CancellationToken.None),
            readFailed ? "Profile.Unavailable" : "Statistics.ProfileNotFound");
        await sender.DidNotReceive().Send(Arg.Any<ReadHydrationTimeBandsQuery>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task DailySummary_MatchesHistoryAndWaterByLocalDay_AcrossTheClockChange() {
        var owner = UserId.New();
        const string zone = "Europe/Berlin";
        var sunday = new DateOnly(2026, 10, 25);
        DateOnly monday = sunday.AddDays(1);
        var start = new DateTime(2026, 10, 24, 22, 0, 0, DateTimeKind.Utc);
        DateTime boundary = start.AddHours(25);
        DateTime end = boundary.AddDays(1).AddTicks(-1);
        var schedule = new UserCalorieSchedule(1800, CalorieCyclingEnabled: true,
            MondayCalories: 1500, TuesdayCalories: null, WednesdayCalories: null, ThursdayCalories: null,
            FridayCalories: null, SaturdayCalories: null, SundayCalories: 2000);
        var oldGoals = new UserDailyGoals(schedule, 100, 40, 60, 25, 1800,
            HydrationGoal: null, StepGoal: null, ScaleMacrosWithCalories: true);
        UserDailyGoals newGoals = oldGoals with { HydrationGoal = 2100, ScaleMacrosWithCalories = false };
        var history = new UserGoalTimeline([new(1, sunday, oldGoals), new(2, monday, newGoals)]);
        var profile = new UserDashboardProfileModel(owner.Value, DashboardLayoutJson: null, DesiredWeightKg: null,
            DesiredWaistCm: null, HydrationGoal: null, WaterGoal: null, ProteinTarget: null, FatTarget: null,
            CarbTarget: null, FiberTarget: null, CalorieSchedule: default, TimeZoneId: zone, GoalHistory: history);
        using var cancellation = new CancellationTokenSource();
        IUserDashboardProfileReadService profiles = Substitute.For<IUserDashboardProfileReadService>();
        profiles.GetDashboardProfileAsync(owner, cancellation.Token, sunday, monday).Returns(Result.Success(profile));
        ISender sender = Substitute.For<ISender>();
        sender.Send(Arg.Any<ReadMealNutritionStatisticsQuery>(), cancellation.Token)
            .Returns(Result.Success<IReadOnlyList<MealNutritionStatisticsBucket>>([
                new(start, boundary.AddTicks(-1), 300, 30, 10, 20, 5, MealCount: 2, TrackedDayCount: 1) {
                    Meals = [new("Other", 2, 300, 30, 10, 20, 5)],
                },
                new(boundary, end, 0, 0, 0, 0, 0),
            ]));
        var hydration = new ReadHydrationTimeBandsQuery(owner, start, end, zone);
        sender.Send(hydration, cancellation.Token)
            .Returns(new Dictionary<DateOnly, IReadOnlyList<long>> { [sunday] = [100, 200, 0, 0, 50] });
        var handler = new GetStatisticsSummaryQueryHandler(sender, Substitute.For<ICurrentUserAccessService>(), new TestReadSnapshot(), profiles);
        var query = new GetStatisticsSummaryQuery(owner.Value, start, end, 1, sunday, monday, zone);

        StatisticsSummaryModel summary = ResultAssert.Success(await handler.Handle(query, cancellation.Token));

        Assert.Equal(2, summary.Days.Count);
        StatisticsDayModel first = summary.Days[0];
        StatisticsDayModel last = summary.Days[1];
        Assert.Multiple(
            () => Assert.Equal(sunday, first.Date),
            () => Assert.Equal(2000, first.CalorieGoal),
            () => Assert.Equal(200, first.ProteinGoal),
            () => Assert.Equal(80, first.FatGoal),
            () => Assert.Equal(120, first.CarbGoal),
            () => Assert.Equal(25, first.FiberGoal),
            () => Assert.Equal(1800, first.WaterGoalMl),
            () => Assert.Equal(350, first.WaterMl),
            () => Assert.Equal([100L, 200, 0, 0, 50], first.WaterByTimeMl),
            () => Assert.Equal(new StatisticsMealModel("Other", 2, 300, 30, 10, 20, 5), Assert.Single(first.Meals)),
            () => Assert.Equal(monday, last.Date),
            () => Assert.Equal(1500, last.CalorieGoal),
            () => Assert.Equal(100, last.ProteinGoal),
            () => Assert.Equal(2100, last.WaterGoalMl),
            () => Assert.Null(last.WaterMl),
            () => Assert.Equal([0L, 0, 0, 0, 0], last.WaterByTimeMl),
            () => Assert.Empty(last.Meals));
        await sender.Received(1).Send(hydration, cancellation.Token);
        await profiles.Received(1).GetDashboardProfileAsync(owner, cancellation.Token, sunday, monday);

        sender.ClearReceivedCalls();
        profiles.ClearReceivedCalls();
        StatisticsSummaryModel combined = ResultAssert.Success(await handler.Handle(query with { QuantizationDays = 2 }, cancellation.Token));
        Assert.Empty(combined.Days);
        Assert.Empty(profiles.ReceivedCalls());
        await sender.DidNotReceive().Send(Arg.Any<ReadHydrationTimeBandsQuery>(), Arg.Any<CancellationToken>());
    }

    public static IEnumerable<object[]> CalendarCases() {
        string[] zones = ["UTC", "Asia/Tbilisi", "America/Los_Angeles", "America/St_Johns", "Asia/Kathmandu", "Pacific/Kiritimati", "Pacific/Pago_Pago", "Europe/Berlin", "Australia/Lord_Howe"];
        string[] days = ["2024-02-29", "2026-01-01", "2026-03-08", "2026-03-29", "2026-09-21", "2026-10-04", "2026-10-25", "2026-11-01", "2026-12-31"];
        foreach (string zone in zones) {
            foreach (string day in days) {
                yield return [zone, day];
            }
        }
    }

    [Theory]
    [MemberData(nameof(CalendarCases))]
    public async Task Summary_UsesExactCalendarDayForMeasurements_AndLocalDayInstantsForMeals(string zoneId, string dateText) {
        var day = DateOnly.ParseExact(dateText, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        var zone = TimeZoneInfo.FindSystemTimeZoneById(zoneId);
        DateTime from = TimeZoneInfo.ConvertTimeToUtc(day.ToDateTime(TimeOnly.MinValue), zone);
        DateTime to = TimeZoneInfo.ConvertTimeToUtc(day.AddDays(1).ToDateTime(TimeOnly.MinValue), zone).AddTicks(-1);
        var calendarDate = day.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        var userId = new UserId(Guid.NewGuid());
        ISender sender = Substitute.For<ISender>();
        sender.Send(Arg.Any<ReadMealNutritionStatisticsQuery>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Success<IReadOnlyList<MealNutritionStatisticsBucket>>([])));
        sender.Send(Arg.Any<ReadWeightSummariesQuery>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<IReadOnlyList<WeightEntrySummaryModel>>([new(calendarDate, calendarDate, 75)]));
        sender.Send(Arg.Any<ReadWaistSummariesQuery>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<IReadOnlyList<WaistEntrySummaryModel>>([new(calendarDate, calendarDate, 82)]));
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        access.EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>()).Returns(Task.FromResult<Error?>(null));
        using var cancellation = new CancellationTokenSource();
        var query = new GetStatisticsSummaryQuery(userId.Value, from, to, 1, day, day, zoneId);

        Result<StatisticsSummaryModel> result = await new GetStatisticsSummaryQueryHandler(sender, access, new TestReadSnapshot(), Substitute.For<IUserDashboardProfileReadService>()).Handle(query, cancellation.Token);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(75, Assert.Single(result.Value.Weight).AverageWeightKg),
            () => Assert.Equal(82, Assert.Single(result.Value.Waist).AverageCircumferenceCm));
        await sender.Received(1).Send(Arg.Is<ReadWeightSummariesQuery>(q => q.UserId == userId && q.DateFrom == calendarDate && q.DateTo == calendarDate), cancellation.Token);
        await sender.Received(1).Send(Arg.Is<ReadWaistSummariesQuery>(q => q.UserId == userId && q.DateFrom == calendarDate && q.DateTo == calendarDate), cancellation.Token);
        await sender.Received(1).Send(Arg.Is<ReadMealNutritionStatisticsQuery>(q => q.UserId == userId && q.DateFrom == from && q.DateTo == to && q.TimeZoneId == zoneId), cancellation.Token);
        Assert.True((await new GetStatisticsSummaryQueryValidator().ValidateAsync(query, cancellation.Token)).IsValid);

        sender.ClearReceivedCalls();
        ResultAssert.Success(await new GetStatisticsSummaryQueryHandler(sender, access, new TestReadSnapshot(), Substitute.For<IUserDashboardProfileReadService>())
            .Handle(query with { BodyDateFrom = null, BodyDateTo = null }, cancellation.Token));
        await sender.Received(1).Send(Arg.Is<ReadWeightSummariesQuery>(q => q.DateFrom == calendarDate && q.DateTo == calendarDate), cancellation.Token);
        await sender.Received(1).Send(Arg.Is<ReadWaistSummariesQuery>(q => q.DateFrom == calendarDate && q.DateTo == calendarDate), cancellation.Token);
    }

    [Theory]
    [InlineData("2026-09-21", null)]
    [InlineData(null, "2026-09-21")]
    [InlineData("2026-09-22", "2026-09-21")]
    [InlineData("2024-01-01", "2026-01-01")]
    [InlineData("2025-01-01", "2026-01-02")]
    public async Task Summary_RejectsIncompleteInvertedAndExcessiveBodyRanges(string? fromText, string? toText) {
        DateOnly? from = fromText is null ? null : DateOnly.ParseExact(fromText, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        DateOnly? to = toText is null ? null : DateOnly.ParseExact(toText, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        var query = new GetStatisticsSummaryQuery(Guid.NewGuid(), DateTime.UtcNow.Date, DateTime.UtcNow.Date, 1, from, to);
        ISender sender = Substitute.For<ISender>();
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        access.EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>()).Returns(Task.FromResult<Error?>(null));
        Result<StatisticsSummaryModel> result = await new GetStatisticsSummaryQueryHandler(sender, access, new TestReadSnapshot(), Substitute.For<IUserDashboardProfileReadService>()).Handle(query, CancellationToken.None);
        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Empty(sender.ReceivedCalls());
        Assert.False((await new GetStatisticsSummaryQueryValidator().ValidateAsync(query)).IsValid);
    }
}
