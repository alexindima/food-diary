using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Application.Queries.GetMealsOverview;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Results;
using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Application.Models;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Queries.ReadMealFavoritesOverview;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Queries.ReadMealFavoriteIds;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Meals.Application.Tests;

public partial class MealsFeatureTests {
    [Fact]
    public async Task Overview_EmptyDiaryDate_ReturnsItsGoalsAndCalendarIndicatorsAcrossDaylightSaving() {
        var user = User.Create("diary-calendar@example.com", "hash");
        DateOnly selected = new(2026, 3, 8);
        DateOnly stripStart = selected.AddDays(-3);
        DateTime start = new(2026, 3, 8, 5, 0, 0, DateTimeKind.Utc);
        IMealProjectionReadRepository repository = Substitute.For<IMealProjectionReadRepository>();
        IUserDailyGoalsReadService goals = Substitute.For<IUserDailyGoalsReadService>();
        using var cancellation = new CancellationTokenSource();
        repository.GetDiaryPageAsync(user.Id, 1, 1,
            Arg.Is<MealQueryFilters>(filter => filter.DateFrom == start && filter.DateTo == start.AddHours(23) && filter.DateToExclusive),
            "Lunch", Arg.Is<TimeZoneInfo>(zone => zone.Id == "America/New_York"), cancellation.Token)
            .Returns(new MealDiaryPage([], 0));
        IReadOnlyList<MealDaySummary> strip = [
            new(stripStart.AddDays(6), 300, 1, 20, 10, 30, 2),
            new(stripStart, 500, 2, 25, 15, 40, 3),
        ];
        repository.GetDaySummariesAsync(user.Id, Arg.Is<IReadOnlyCollection<DateOnly>>(dates =>
                dates.Count == 7 && dates.Min() == stripStart && dates.Max() == stripStart.AddDays(6)),
            Arg.Any<TimeZoneInfo>(), cancellation.Token).Returns(strip);
        var schedule = new UserCalorieSchedule(2100, CalorieCyclingEnabled: true, MondayCalories: null, TuesdayCalories: null,
            WednesdayCalories: null, ThursdayCalories: null, FridayCalories: null, SaturdayCalories: null, SundayCalories: 1800);
        var targets = new UserDailyGoals(schedule, 100, 40, 110, 25, WaterGoal: null, HydrationGoal: null, StepGoal: null, ScaleMacrosWithCalories: true);
        goals.GetDailyGoalsAsync(user.Id, Arg.Is<IReadOnlyCollection<DateOnly>>(dates => dates.Single() == selected), cancellation.Token)
            .Returns(new Dictionary<DateOnly, UserDailyGoals> { [selected] = targets.ForDate(selected) });
        var handler = new GetMealsOverviewQueryHandler(repository, CreateFavoriteSender(), CreateCurrentUserAccessService(user), new TestReadSnapshot(), goals);
        Result<MealOverviewModel> result = await handler.Handle(new GetMealsOverviewQuery(user.Id.Value, 3, 7, DateFrom: null, DateTo: null,
            TimeZoneId: "America/New_York", IncludeFavorites: false, Search: " Lunch ", DiaryDate: selected, StripStart: stripStart), cancellation.Token);

        ResultAssert.Success(result);
        Assert.Equal([stripStart, stripStart.AddDays(6)], result.Value.DatesWithMeals);
        Assert.Equal(new MealDaySummary(selected, 0, 0, 0, 0, 0, 0) {
            CalorieGoal = 1800,
            ProteinGoal = 150,
            FatGoal = 60,
            CarbGoal = 165,
            FiberGoal = 25,
        }, Assert.Single(result.Value.DaySummaries));
        Assert.Empty(result.Value.AllMeals.Data);
    }

    [Fact]
    public async Task Overview_DiaryPage_ReportsDayCountAndUnfilteredSummariesForOnlyThoseDays() {
        var user = User.Create("diary-history@example.com", "hash");
        DateOnly selected = new(2026, 3, 8);
        var instant = new DateTime(2026, 3, 7, 21, 0, 0, DateTimeKind.Utc);
        IMealProjectionReadRepository repository = Substitute.For<IMealProjectionReadRepository>();
        MealProjectionReadModel[] matches = [
            ToMealProjectionReadModel(Meal.Create(user.Id, instant.AddMinutes(1))),
            ToMealProjectionReadModel(Meal.Create(user.Id, instant)),
        ];
        repository.GetDiaryPageAsync(user.Id, 2, 1, Arg.Any<MealQueryFilters>(), search: null, Arg.Any<TimeZoneInfo>(), CancellationToken.None)
            .Returns(new MealDiaryPage(matches, 3));
        var day = new MealDaySummary(selected, 1500, 6, 120, 45, 160, 14) { UnknownNutrients = ["fiberPerBase"] };
        repository.GetDaySummariesAsync(user.Id, Arg.Any<IReadOnlyCollection<DateOnly>>(), Arg.Any<TimeZoneInfo>(), CancellationToken.None)
            .Returns(new[] { day });
        IUserDailyGoalsReadService goals = Substitute.For<IUserDailyGoalsReadService>();
        goals.GetDailyGoalsAsync(user.Id, Arg.Any<IReadOnlyCollection<DateOnly>>(), CancellationToken.None)
            .Returns(new Dictionary<DateOnly, UserDailyGoals>());
        var handler = new GetMealsOverviewQueryHandler(repository, CreateFavoriteSender(), CreateCurrentUserAccessService(user), new TestReadSnapshot(), goals);
        var query = new GetMealsOverviewQuery(user.Id.Value, 2, 1, DateFrom: null, DateTo: null, TimeZoneOffsetMinutes: 240, GroupByDay: true);
        Result<MealOverviewModel> result = await handler.Handle(query, CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(2, result.Value.AllMeals.Data.Count);
        Assert.Equal(3, result.Value.AllMeals.TotalItems);
        Assert.Equal(3, result.Value.AllMeals.TotalPages);
        Assert.Equal(day, Assert.Single(result.Value.DaySummaries));
        Assert.Empty(result.Value.DatesWithMeals);
    }

    [Fact]
    public async Task Overview_DiaryPage_RejectsInvalidRangesAndOverflowInsteadOfReturningPartialData() {
        var user = User.Create("diary-overflow@example.com", "hash");
        IMealProjectionReadRepository repository = Substitute.For<IMealProjectionReadRepository>();
        var query = new GetMealsOverviewQuery(user.Id.Value, 1, 7, DateFrom: null, DateTo: null, GroupByDay: true);
        var handler = new GetMealsOverviewQueryHandler(repository, CreateFavoriteSender(), CreateCurrentUserAccessService(user), new TestReadSnapshot(),
            Substitute.For<IUserDailyGoalsReadService>());
        foreach (GetMealsOverviewQuery invalid in new[] { query with { DiaryDate = DateOnly.MinValue }, query with { StripStart = DateOnly.MaxValue.AddDays(-6) } }) {
            Assert.False((await new GetMealsOverviewQueryValidator().ValidateAsync(invalid)).IsValid);
            ResultAssert.Failure(await handler.Handle(invalid, CancellationToken.None));
        }
        Assert.Empty(repository.ReceivedCalls());
        repository.GetDiaryPageAsync(user.Id, 1, 7, Arg.Any<MealQueryFilters>(), search: null, Arg.Any<TimeZoneInfo>(), CancellationToken.None)
            .Returns((MealDiaryPage?)null);
        ResultAssert.Failure(await handler.Handle(query, CancellationToken.None));
        await repository.DidNotReceiveWithAnyArgs().GetDaySummariesAsync(default, default!, default!, default);
    }

    [Theory]
    [InlineData("Asia/Tbilisi", null, 22)]
    [InlineData("Pacific/Kiritimati", null, 22)]
    [InlineData("America/New_York", null, 21)]
    [InlineData(null, 240, 22)]
    [InlineData(null, -660, 21)]
    public async Task Overview_AggregatesDistinctLocalPageDates_WithUserAndCancellation(string? zoneId, int? offset, int day) {
        var user = User.Create("summary@example.com", "hash");
        IMealProjectionReadRepository repository = Substitute.For<IMealProjectionReadRepository>();
        var instant = new DateTime(2026, 9, 21, 21, 0, 0, DateTimeKind.Utc);
        IReadOnlyList<MealProjectionReadModel> items = [ToMealProjectionReadModel(Meal.Create(user.Id, instant, MealType.Dinner)), ToMealProjectionReadModel(Meal.Create(user.Id, instant.AddMinutes(10), MealType.Dinner))];
        using var cancellation = new CancellationTokenSource();
        repository.GetPagedMealProjectionsAsync(user.Id, 2, 2, Arg.Any<MealQueryFilters>(), cancellation.Token).Returns((items, 10));
        var date = new DateOnly(2026, 9, day);
        IReadOnlyList<MealDaySummary> summaries = [new(date, 2500, 8, 150, 70, 275, 26)];
        var schedule = new UserCalorieSchedule(2100, CalorieCyclingEnabled: true, MondayCalories: 1800, TuesdayCalories: 2400,
            WednesdayCalories: null, ThursdayCalories: null, FridayCalories: null, SaturdayCalories: null, SundayCalories: null);
        var targets = new UserDailyGoals(schedule, 100, 40, 110, 25, WaterGoal: null, HydrationGoal: null, StepGoal: null, ScaleMacrosWithCalories: true);
        IUserDailyGoalsReadService goals = Substitute.For<IUserDailyGoalsReadService>();
        goals.GetDailyGoalsAsync(user.Id, Arg.Is<IReadOnlyCollection<DateOnly>>(dates => dates.Count == 1 && dates.Contains(date)), cancellation.Token)
            .Returns(new Dictionary<DateOnly, UserDailyGoals> { [date] = targets.ForDate(date) });
        repository.GetDaySummariesAsync(user.Id, Arg.Any<IReadOnlyCollection<DateOnly>>(), Arg.Any<TimeZoneInfo>(), cancellation.Token).Returns(summaries);
        ISender sender = Substitute.For<ISender>();
        sender.Send(Arg.Any<ReadMealFavoriteIdsQuery>(), cancellation.Token).Returns(new Dictionary<MealId, FavoriteMealId>());
        var handler = new GetMealsOverviewQueryHandler(repository, sender, CreateCurrentUserAccessService(user), new TestReadSnapshot(), goals);
        Result<MealOverviewModel> result = await handler.Handle(new GetMealsOverviewQuery(user.Id.Value, 2, 2, DateFrom: null, DateTo: null, MealTypes: ["Dinner"], TimeZoneId: zoneId, TimeZoneOffsetMinutes: offset, IncludeFavorites: false), cancellation.Token);
        ResultAssert.Success(result);
        Assert.Equal(summaries[0] with {
            CalorieGoal = day == 21 ? 1800 : 2400,
            ProteinGoal = day == 21 ? 150 : 200,
            FatGoal = day == 21 ? 60 : 80,
            CarbGoal = day == 21 ? 165 : 220,
            FiberGoal = 25,
        }, Assert.Single(result.Value.DaySummaries));
        Assert.Empty(result.Value.FavoriteItems);
        await repository.Received(1).GetDaySummariesAsync(user.Id, Arg.Is<IReadOnlyCollection<DateOnly>>(dates => dates.Count == 1 && dates.Contains(new DateOnly(2026, 9, day))), Arg.Any<TimeZoneInfo>(), cancellation.Token);
        Assert.DoesNotContain(sender.ReceivedCalls(), call => call.GetArguments().OfType<ReadMealFavoritesOverviewQuery>().Any());
    }

    [Fact]
    public async Task Overview_EmptyPage_SkipsAggregation() {
        IMealProjectionReadRepository repository = Substitute.For<IMealProjectionReadRepository>();
        var user = User.Create("empty-summary@example.com", "hash");
        repository.GetPagedMealProjectionsAsync(user.Id, 1, 10, Arg.Any<MealQueryFilters>(), Arg.Any<CancellationToken>()).Returns((Array.Empty<MealProjectionReadModel>(), 0));
        IUserDailyGoalsReadService goals = Substitute.For<IUserDailyGoalsReadService>();
        var handler = new GetMealsOverviewQueryHandler(repository, CreateFavoriteSender(), CreateCurrentUserAccessService(user), new TestReadSnapshot(), goals);
        Result<MealOverviewModel> result = await handler.Handle(new GetMealsOverviewQuery(user.Id.Value, 1, 10, DateFrom: null, DateTo: null), CancellationToken.None);
        ResultAssert.Success(result);
        Assert.Empty(result.Value.DaySummaries);
        Assert.Empty(goals.ReceivedCalls());
        await repository.DidNotReceiveWithAnyArgs().GetDaySummariesAsync(default, default!, default!, default);
    }

    [Theory]
    [InlineData("not/a-zone", null)]
    [InlineData(null, 841)]
    [InlineData(null, -841)]
    public async Task Overview_InvalidTimezone_IsRejectedBeforeReading(string? zoneId, int? offset) {
        IMealProjectionReadRepository repository = Substitute.For<IMealProjectionReadRepository>();
        var user = User.Create("invalid-summary@example.com", "hash");
        var query = new GetMealsOverviewQuery(user.Id.Value, 1, 10, DateFrom: null, DateTo: null, TimeZoneId: zoneId, TimeZoneOffsetMinutes: offset);
        Assert.False((await new GetMealsOverviewQueryValidator().ValidateAsync(query)).IsValid);
        var handler = new GetMealsOverviewQueryHandler(repository, CreateFavoriteSender(), CreateCurrentUserAccessService(user), new TestReadSnapshot(),
            Substitute.For<IUserDailyGoalsReadService>());
        ResultAssert.Failure(await handler.Handle(query, CancellationToken.None));
        Assert.Empty(repository.ReceivedCalls());
    }
}
