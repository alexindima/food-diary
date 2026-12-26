using FoodDiary.Testing;
using FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationInterval;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadMealNutritionStatistics;
using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Contracts.Models;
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
            RequestTestSender.Route((statistics, [typeof(ReadMealNutritionStatisticsQuery)]), (hydration, [typeof(ReadHydrationIntervalQuery)])),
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
            RequestTestSender.Route((statistics, [typeof(ReadMealNutritionStatisticsQuery)]), (hydration, [typeof(ReadHydrationIntervalQuery)])),
            new Clock(), new TestReadSnapshot());
        var query = new GetDiaryStatisticsQuery(owner.Value,
            string.Equals(scenario, "days", StringComparison.Ordinal) ? 2 : 1);
        Result<DiaryStatisticsSummaryModel> result = await handler.Handle(query, CancellationToken.None);
        Assert.Equal(expectedCode, result.Error.Code);
        Assert.Empty(goals.ReceivedCalls());
        Assert.Empty(statistics.ReceivedCalls());
        Assert.Empty(hydration.ReceivedCalls());
    }

    [Fact]
    public async Task SevenDays_UsesLocalBoundariesAndIncludesEmptyDaysInAverage() {
        var owner = new UserId(Guid.NewGuid());
        IUserCalendarProfileReadService calendars = Substitute.For<IUserCalendarProfileReadService>();
        IUserDiaryGoalsReadService goals = Substitute.For<IUserDiaryGoalsReadService>();
        calendars.GetCalendarProfileAsync(owner, Arg.Any<CancellationToken>()).Returns(Result.Success(Profile(owner)));
        var from = new DateOnly(2026, 3, 4);
        var to = new DateOnly(2026, 3, 10);
        var targets = Enumerable.Range(0, 7).ToDictionary(from.AddDays, offset => (double?)(offset == 4 ? 2500 : 2000));
        using var source = new CancellationTokenSource();
        goals.GetDiaryGoalsAsync(owner, from, to, source.Token).Returns(Result.Success(new UserDiaryGoalsModel(2000, targets)));
        ISender statistics = Substitute.For<ISender>();
        statistics.Send(Arg.Is<ReadMealNutritionStatisticsQuery>(query => query.UserId == owner && query.QuantizationDays == 2), Arg.Any<CancellationToken>()).Returns(call => {
            ReadMealNutritionStatisticsQuery request = call.Arg<ReadMealNutritionStatisticsQuery>();
            DateTime startUtc = request.DateFrom;
            DateTime endUtc = request.DateTo;
            bool recorded = startUtc.Day == 4;
            return Result.Success<IReadOnlyList<MealNutritionStatisticsBucket>>([
                new(startUtc, endUtc, recorded ? 700 : 0, 0, 0, 0, 0, TotalProteins: recorded ? 70 : 0, MealCount: recorded ? 2 : 0),
            ]);
        });
        ISender hydration = Substitute.For<ISender>();
        hydration.Send(Arg.Is<ReadHydrationIntervalQuery>(q => q.UserId == owner), Arg.Any<CancellationToken>()).Returns(250L);
        var handler = new GetDiaryStatisticsQueryHandler(Substitute.For<ICurrentUserAccessService>(), calendars, goals,
            RequestTestSender.Route((statistics, [typeof(ReadMealNutritionStatisticsQuery)]), (hydration, [typeof(ReadHydrationIntervalQuery)])),
            new Clock(), new TestReadSnapshot());

        Result<DiaryStatisticsSummaryModel> result = await handler.Handle(new GetDiaryStatisticsQuery(owner.Value, 7), source.Token);

        Assert.True(result.IsSuccess);
        Assert.Equal(7, result.Value.CalendarDays);
        Assert.Equal(1, result.Value.DaysWithMeals);
        Assert.Equal(100, result.Value.AverageCaloriesPerCalendarDay);
        Assert.Equal(70, result.Value.TotalProteins);
        Assert.Equal(1750, result.Value.TotalWaterMl);
        Assert.Equal(2500, result.Value.Days[4].CalorieGoal);
        Assert.Equal(2000, result.Value.DailyWaterGoalMl);
        await calendars.Received(1).GetCalendarProfileAsync(owner, source.Token);
        await goals.Received(1).GetDiaryGoalsAsync(owner, from, to, source.Token);
        await statistics.Received(1).Send(Arg.Is<ReadMealNutritionStatisticsQuery>(query => query.UserId == owner && query.DateFrom == new DateTime(2026, 3, 8, 5, 0, 0, DateTimeKind.Utc) && query.DateTo == new DateTime(2026, 3, 9, 4, 0, 0, DateTimeKind.Utc).AddTicks(-10) && query.QuantizationDays == 2), Arg.Any<CancellationToken>());
        await hydration.Received(1).Send(new ReadHydrationIntervalQuery(owner, new DateTime(2026, 3, 8, 5, 0, 0, DateTimeKind.Utc), new DateTime(2026, 3, 9, 4, 0, 0, DateTimeKind.Utc)), Arg.Any<CancellationToken>());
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
        sender.Send(Arg.Any<ReadMealNutritionStatisticsQuery>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success<IReadOnlyList<MealNutritionStatisticsBucket>>([]));
        var handler = new GetDiaryStatisticsQueryHandler(Substitute.For<ICurrentUserAccessService>(), calendars, goals,
            sender, new Clock(), new TestReadSnapshot());

        DiaryStatisticsSummaryModel result = ResultAssert.Success(await handler.Handle(
            new GetDiaryStatisticsQuery(owner.Value), CancellationToken.None));

        Assert.Equal("UTC", result.TimeZoneId);
        Assert.Null(result.DailyWaterGoalMl);
        Assert.Null(Assert.Single(result.Days).CalorieGoal);
        await sender.Received(1).Send(new ReadHydrationIntervalQuery(owner, date.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc),
            date.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc)), Arg.Any<CancellationToken>());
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
        statistics.Send(Arg.Is<ReadMealNutritionStatisticsQuery>(query => query.UserId == owner && query.QuantizationDays == 2), Arg.Any<CancellationToken>())
            .Returns(Result.Failure<IReadOnlyList<MealNutritionStatisticsBucket>>(new Error("Statistics.Unavailable", "Unavailable.", ErrorKind.Internal)));
        ISender hydration = Substitute.For<ISender>();
        var handler = new GetDiaryStatisticsQueryHandler(Substitute.For<ICurrentUserAccessService>(), calendars, goals,
            RequestTestSender.Route((statistics, [typeof(ReadMealNutritionStatisticsQuery)]), (hydration, [typeof(ReadHydrationIntervalQuery)])),
            new Clock(), new TestReadSnapshot());

        Result<DiaryStatisticsSummaryModel> result = await handler.Handle(new GetDiaryStatisticsQuery(owner.Value), CancellationToken.None);

        Assert.Equal("Statistics.Unavailable", result.Error.Code);
        await hydration.DidNotReceive().Send(Arg.Is<ReadHydrationIntervalQuery>(q => true), Arg.Any<CancellationToken>());
    }

    private static UserCalendarProfileModel Profile(UserId owner) => new(owner.Value, "America/New_York");

    [ExcludeFromCodeCoverage]
    private sealed class Clock : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(2026, 3, 10, 12, 0, 0, TimeSpan.Zero);
    }
}
