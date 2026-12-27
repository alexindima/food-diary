using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Testing;
using FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationByDay;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadMealNutritionByDay;
using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Statistics.Application.Models;
using FoodDiary.Modules.Statistics.Application.Queries.GetDiaryStatistics;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Statistics.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed partial class DiaryStatisticsQueryTests {
    [Fact]
    public async Task CorruptSystemTimeZone_DoesNotQueryNutritionOrHydration() {
        var owner = new UserId(Guid.NewGuid());
        IUserCalendarProfileReadService calendars = Substitute.For<IUserCalendarProfileReadService>();
        IUserDiaryGoalsReadService goals = Substitute.For<IUserDiaryGoalsReadService>();
        calendars.GetCalendarProfileAsync(owner, Arg.Any<CancellationToken>()).Returns(Result.Success(Profile(owner)));
        ISender statistics = Substitute.For<ISender>();
        ISender hydration = Substitute.For<ISender>();
        var handler = new GetDiaryStatisticsQueryHandler(Substitute.For<ICurrentUserAccessService>(), calendars, goals,
            RequestTestSender.Route((statistics, [typeof(ReadMealNutritionByDayQuery)]), (hydration, [typeof(ReadHydrationByDayQuery)])),
            new Clock(), new TestReadSnapshot());

        Result<DiaryStatisticsSummaryModel> result = await handler.HandleAsync(new GetDiaryStatisticsQuery(owner.Value, 1),
            _ => throw new InvalidTimeZoneException("Corrupt system rules."), CancellationToken.None);

        Assert.Equal("Statistics.InvalidTimeZone", result.Error.Code);
        Assert.Empty(goals.ReceivedCalls());
        Assert.Empty(statistics.ReceivedCalls());
        Assert.Empty(hydration.ReceivedCalls());
    }

    [Theory]
    [InlineData("access", "User.AccessDenied")]
    [InlineData("days", "Statistics.InvalidDays")]
    [InlineData("profile", "Profile.Unavailable")]
    [InlineData("owner", "Statistics.ProfileNotFound")]
    [InlineData("zone", "Statistics.InvalidTimeZone")]
    public async Task InvalidRequestOrProfile_DoesNotQueryNutritionOrHydration(string scenario, string expectedCode) {
        var owner = new UserId(Guid.NewGuid());
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        if (string.Equals(scenario, "access", StringComparison.Ordinal)) {
            access.EnsureCanAccessAsync(owner, Arg.Any<CancellationToken>()).Returns(new Error("User.AccessDenied", "Denied"));
        }
        IUserCalendarProfileReadService calendars = Substitute.For<IUserCalendarProfileReadService>();
        IUserDiaryGoalsReadService goals = Substitute.For<IUserDiaryGoalsReadService>();
        UserCalendarProfileModel profile = Profile(owner) with {
            Id = string.Equals(scenario, "owner", StringComparison.Ordinal) ? Guid.NewGuid() : owner.Value,
            TimeZoneId = string.Equals(scenario, "zone", StringComparison.Ordinal) ? "Unknown/Zone" : "UTC",
        };
        calendars.GetCalendarProfileAsync(owner, Arg.Any<CancellationToken>()).Returns(string.Equals(scenario, "profile", StringComparison.Ordinal)
            ? Result.Failure<UserCalendarProfileModel>(new Error("Profile.Unavailable", "Unavailable")) : Result.Success(profile));
        ISender statistics = Substitute.For<ISender>();
        ISender hydration = Substitute.For<ISender>();
        var handler = new GetDiaryStatisticsQueryHandler(access, calendars, goals,
            RequestTestSender.Route((statistics, [typeof(ReadMealNutritionByDayQuery)]), (hydration, [typeof(ReadHydrationByDayQuery)])),
            new Clock(), new TestReadSnapshot());
        var query = new GetDiaryStatisticsQuery(owner.Value,
            string.Equals(scenario, "days", StringComparison.Ordinal) ? 2 : 1);
        Result<DiaryStatisticsSummaryModel> result = await handler.Handle(query, CancellationToken.None);
        Assert.Equal(expectedCode, result.Error.Code);
        Assert.Empty(goals.ReceivedCalls());
        Assert.Empty(statistics.ReceivedCalls());
        Assert.Empty(hydration.ReceivedCalls());
    }

    [Theory]
    [InlineData(3, 8, 5, 23)]
    [InlineData(11, 1, 4, 25)]
    public async Task SevenDays_UsesOneReadPerOwnerWithSharedCalendarAndEmptyDays(
        int month, int day, int startHourUtc, int hours) {
        var owner = new UserId(Guid.NewGuid());
        IUserCalendarProfileReadService calendars = Substitute.For<IUserCalendarProfileReadService>();
        IUserDiaryGoalsReadService goals = Substitute.For<IUserDiaryGoalsReadService>();
        calendars.GetCalendarProfileAsync(owner, Arg.Any<CancellationToken>()).Returns(Result.Success(Profile(owner)));
        var transition = new DateOnly(2026, month, day);
        DateOnly from = transition.AddDays(-4);
        DateOnly to = transition.AddDays(2);
        var targets = Enumerable.Range(0, 7).ToDictionary(from.AddDays, offset => (double?)(offset == 4 ? 2500 : 2000));
        using var source = new CancellationTokenSource();
        goals.GetDiaryGoalsAsync(owner, from, to, source.Token).Returns(Result.Success(new UserDiaryGoalsModel(2000, targets)));
        ISender statistics = Substitute.For<ISender>();
        IReadOnlyDictionary<DateOnly, MealDayNutrition> totals = new Dictionary<DateOnly, MealDayNutrition> {
            [from] = new(700, 70, 20, 90, 10, 2),
        };
        statistics.Send(Arg.Is<ReadMealNutritionByDayQuery>(query => query.UserId == owner), source.Token).Returns(Result.Success(totals));
        ISender hydration = Substitute.For<ISender>();
        IReadOnlyDictionary<DateOnly, long> water = new Dictionary<DateOnly, long> {
            [transition] = int.MaxValue,
            [to] = 250L,
        };
        hydration.Send(Arg.Is<ReadHydrationByDayQuery>(query => query.UserId == owner), source.Token).Returns(water);
        var handler = new GetDiaryStatisticsQueryHandler(Substitute.For<ICurrentUserAccessService>(), calendars, goals,
            RequestTestSender.Route((statistics, [typeof(ReadMealNutritionByDayQuery)]), (hydration, [typeof(ReadHydrationByDayQuery)])),
            new Clock(to), new TestReadSnapshot());

        Result<DiaryStatisticsSummaryModel> result = await handler.Handle(new GetDiaryStatisticsQuery(owner.Value, 7), source.Token);

        Assert.True(result.IsSuccess);
        Assert.Equal(7, result.Value.CalendarDays);
        Assert.Equal(1, result.Value.DaysWithMeals);
        Assert.Equal(100, result.Value.AverageCaloriesPerCalendarDay);
        Assert.Equal(70, result.Value.TotalProteins);
        Assert.Equal(int.MaxValue + 250L, result.Value.TotalWaterMl);
        Assert.Equal(2, result.Value.MealCount);
        Assert.Equal(20, result.Value.TotalFats);
        Assert.Equal(90, result.Value.TotalCarbs);
        Assert.Equal(10, result.Value.TotalFiber);
        Assert.Equal(0, result.Value.Days[0].WaterMl);
        Assert.Equal(0, result.Value.Days[4].Calories);
        Assert.Equal(int.MaxValue, result.Value.Days[4].WaterMl);
        Assert.Equal(2500, result.Value.Days[4].CalorieGoal);
        Assert.Equal(2000, result.Value.DailyWaterGoalMl);
        await calendars.Received(1).GetCalendarProfileAsync(owner, source.Token);
        await goals.Received(1).GetDiaryGoalsAsync(owner, from, to, source.Token);
        ReadMealNutritionByDayQuery mealsRequest = Assert.IsType<ReadMealNutritionByDayQuery>(Assert.Single(statistics.ReceivedCalls()).GetArguments()[0]);
        ReadHydrationByDayQuery waterRequest = Assert.IsType<ReadHydrationByDayQuery>(Assert.Single(hydration.ReceivedCalls()).GetArguments()[0]);
        Assert.Same(mealsRequest.Days, waterRequest.Days);
        LocalDayIntervals days = mealsRequest.Days;
        Assert.Equal(7, days.Count);
        Assert.Equal(from, days.FirstDate);
        var start = new DateTime(2026, month, day, startHourUtc, 0, 0, DateTimeKind.Utc);
        DateTime end = start.AddHours(hours);
        Assert.Equal(start.AddDays(-4), days.StartUtc);
        Assert.Equal(end.AddDays(2), days.EndExclusiveUtc);
        Func<DateTime, DateOnly> key = days.DayKey<DateTime>(timestamp => timestamp).Compile();
        Assert.Equal(transition.AddDays(-1), key(start.AddTicks(-1)));
        Assert.Equal(transition, key(start));
        Assert.Equal(transition, key(end.AddTicks(-1)));
        Assert.Equal(transition.AddDays(1), key(end));
    }

    [Fact]
    public async Task MissingTimeZone_UsesUtcAndKeepsUnsetGoals() {
        var owner = UserId.New();
        var date = new DateOnly(2026, 3, 10);
        IUserCalendarProfileReadService calendars = Substitute.For<IUserCalendarProfileReadService>();
        IUserDiaryGoalsReadService goals = Substitute.For<IUserDiaryGoalsReadService>();
        calendars.GetCalendarProfileAsync(owner, Arg.Any<CancellationToken>()).Returns(Result.Success(new UserCalendarProfileModel(owner.Value, TimeZoneId: null)));
        goals.GetDiaryGoalsAsync(owner, date, date, Arg.Any<CancellationToken>()).Returns(Result.Success(
            new UserDiaryGoalsModel(EffectiveWaterGoal: null, new Dictionary<DateOnly, double?> { [date] = null })));
        ISender sender = Substitute.For<ISender>();
        sender.Send(Arg.Any<ReadMealNutritionByDayQuery>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success<IReadOnlyDictionary<DateOnly, MealDayNutrition>>(new Dictionary<DateOnly, MealDayNutrition>()));
        sender.Send(Arg.Any<ReadHydrationByDayQuery>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<DateOnly, long>());
        var handler = new GetDiaryStatisticsQueryHandler(Substitute.For<ICurrentUserAccessService>(), calendars, goals,
            sender, new Clock(), new TestReadSnapshot());

        DiaryStatisticsSummaryModel result = ResultAssert.Success(await handler.Handle(
            new GetDiaryStatisticsQuery(owner.Value), CancellationToken.None));

        Assert.Equal("UTC", result.TimeZoneId);
        Assert.Null(result.DailyWaterGoalMl);
        Assert.Null(Assert.Single(result.Days).CalorieGoal);
        await sender.Received(1).Send(Arg.Is<ReadHydrationByDayQuery>(query => query.UserId == owner &&
            query.Days.StartUtc == date.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc) &&
            query.Days.EndExclusiveUtc == date.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc)), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ReadFailure_IsNotReportedAsAnEmptyDiary() {
        var owner = new UserId(Guid.NewGuid());
        IUserCalendarProfileReadService calendars = Substitute.For<IUserCalendarProfileReadService>();
        IUserDiaryGoalsReadService goals = Substitute.For<IUserDiaryGoalsReadService>();
        calendars.GetCalendarProfileAsync(owner, Arg.Any<CancellationToken>()).Returns(Result.Success(Profile(owner)));
        var today = new DateOnly(2026, 3, 10);
        goals.GetDiaryGoalsAsync(owner, today, today, Arg.Any<CancellationToken>()).Returns(Result.Success(
            new UserDiaryGoalsModel(EffectiveWaterGoal: null, new Dictionary<DateOnly, double?> { [today] = null })));
        ISender statistics = Substitute.For<ISender>();
        statistics.Send(Arg.Is<ReadMealNutritionByDayQuery>(query => query.UserId == owner && query.Days.Count == 1), Arg.Any<CancellationToken>())
            .Returns(Result.Failure<IReadOnlyDictionary<DateOnly, MealDayNutrition>>(new Error("Statistics.Unavailable", "Unavailable.", ErrorKind.Internal)));
        ISender hydration = Substitute.For<ISender>();
        var handler = new GetDiaryStatisticsQueryHandler(Substitute.For<ICurrentUserAccessService>(), calendars, goals,
            RequestTestSender.Route((statistics, [typeof(ReadMealNutritionByDayQuery)]), (hydration, [typeof(ReadHydrationByDayQuery)])),
            new Clock(), new TestReadSnapshot());

        Result<DiaryStatisticsSummaryModel> result = await handler.Handle(new GetDiaryStatisticsQuery(owner.Value), CancellationToken.None);

        Assert.Equal("Statistics.Unavailable", result.Error.Code);
        await hydration.DidNotReceive().Send(Arg.Is<ReadHydrationByDayQuery>(q => true), Arg.Any<CancellationToken>());
    }

    [Fact]
    public void DayIntervals_RejectInvalidRangesAndPreserveOriginalBoundaries() {
        var date = new DateOnly(2026, 3, 8);
        var start = new DateTime(2026, 3, 8, 5, 0, 0, DateTimeKind.Utc);
        DateTime end = start.AddHours(23);
        DateTime[] boundaries = [start, end];
        var intervals = new LocalDayIntervals(date, boundaries);
        boundaries[1] = start;

        Assert.Equal(end, intervals.EndExclusiveUtc);
        Assert.Throws<ArgumentOutOfRangeException>(() => new LocalDayIntervals(date, [start]));
        Assert.Throws<ArgumentOutOfRangeException>(() => new LocalDayIntervals(date, [.. Enumerable.Repeat(start, 9)]));
        Assert.Throws<ArgumentOutOfRangeException>(() => new LocalDayIntervals(DateOnly.MaxValue, [start, start, end]));
        Assert.Throws<ArgumentException>(() => new LocalDayIntervals(date, [DateTime.SpecifyKind(start, DateTimeKind.Unspecified), end]));
        Assert.Throws<ArgumentException>(() => new LocalDayIntervals(date, [end, start]));
        Assert.Throws<ArgumentException>(() => new LocalDayIntervals(date, [start, start.AddDays(3)]));
    }

    private static UserCalendarProfileModel Profile(UserId owner) => new(owner.Value, "America/New_York");

    [ExcludeFromCodeCoverage]
    private sealed class Clock(DateOnly? today = null) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new((today ?? new DateOnly(2026, 3, 10)).ToDateTime(new TimeOnly(12, 0), DateTimeKind.Utc));
    }
}
