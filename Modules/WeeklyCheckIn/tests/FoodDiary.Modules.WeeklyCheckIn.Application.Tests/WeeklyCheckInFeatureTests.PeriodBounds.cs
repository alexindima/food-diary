using FoodDiary.Mediator;
using FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationByDay;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadMealNutritionStatistics;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyCheckIn;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Tests;

public sealed partial class WeeklyCheckInFeatureTests {
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task GetWeeklyCheckIn_IncludesLastDayMealsButExcludesNextDay(bool currentWeek) {
        var user = User.Create("weekly-bounds@example.com", "hashed");
        DateTime weekStart = currentWeek ? Today : Today.AddDays(-7);
        DateTime lastDay = currentWeek ? Today : weekStart.AddDays(6);
        (DateTime Date, double Calories)[] meals = [
            (lastDay.AddDays(-7).AddHours(15), 100),
            (lastDay.AddDays(-6).AddHours(15), currentWeek ? 500 : 0),
            (lastDay.AddHours(15), 200),
            (lastDay.AddDays(1), 10000),
        ];
        ISender statistics = Substitute.For<ISender>();
        statistics.Send(Arg.Any<ReadMealNutritionStatisticsQuery>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                ReadMealNutritionStatisticsQuery query = call.Arg<ReadMealNutritionStatisticsQuery>();
                double calories = meals.Where(meal => meal.Date >= query.DateFrom && meal.Date <= query.DateTo)
                    .Sum(meal => meal.Calories);
                return Result.Success<IReadOnlyList<MealNutritionStatisticsBucket>>([
                    new(query.DateFrom, query.DateTo, calories, 0, 0, 0, 0),
                ]);
            });
        GetWeeklyCheckInQueryHandler handler = CreateHandler(
            statisticsReadService: statistics,
            profileService: CreateProfileService(user));

        Result<WeeklyCheckInModel> result = await handler.Handle(
            new GetWeeklyCheckInQuery(user.Id.Value, DateOnly.FromDateTime(weekStart)), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Multiple(
            () => Assert.Equal(200, result.Value.ThisWeek.TotalCalories),
            () => Assert.Equal(100, result.Value.LastWeek.TotalCalories),
            () => Assert.Equal(currentWeek ? 200 : 28.6, result.Value.ThisWeek.AvgDailyCalories),
            () => Assert.Equal(currentWeek ? 100 : 14.3, result.Value.LastWeek.AvgDailyCalories));
    }
    [Theory]
    [InlineData(1)]
    [InlineData(3)]
    [InlineData(7)]
    public async Task GetWeeklyCheckIn_NormalizesAveragesByElapsedCalendarDays(int elapsedDays) {
        var user = User.Create("weekly-averages@example.com", "hashed");
        ISender statistics = Substitute.For<ISender>();
        statistics.Send(Arg.Any<ReadMealNutritionStatisticsQuery>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                ReadMealNutritionStatisticsQuery query = call.Arg<ReadMealNutritionStatisticsQuery>();
                int days = (query.DateTo.Date - query.DateFrom.Date).Days + 1;
                return Result.Success<IReadOnlyList<MealNutritionStatisticsBucket>>([
                    .. Enumerable.Range(0, days).Select(day => new MealNutritionStatisticsBucket(
                        query.DateFrom.AddDays(day), query.DateFrom.AddDays(day), 2000, 0, 0, 0, 0,
                        TotalProteins: 100, TotalFats: 60, TotalCarbs: 250)),
                ]);
            });
        ISender hydration = Substitute.For<ISender>();
        hydration.Send(Arg.Any<ReadHydrationByDayQuery>(), Arg.Any<CancellationToken>())
            .Returns<IReadOnlyDictionary<DateOnly, long>>(call => {
                ReadHydrationByDayQuery query = call.Arg<ReadHydrationByDayQuery>();
                return Enumerable.Range(0, query.Days.Count).ToDictionary(query.Days.FirstDate.AddDays, _ => 2000L);
            });
        GetWeeklyCheckInQueryHandler handler = CreateHandler(
            statisticsReadService: statistics, hydrationEntryReadService: hydration,
            profileService: CreateProfileService(user), today: Today.AddDays(elapsedDays - 1));

        Result<WeeklyCheckInModel> result = await handler.Handle(new GetWeeklyCheckInQuery(user.Id.Value), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal(2000 * elapsedDays, result.Value.ThisWeek.TotalCalories);
        Assert.Equal(2000, result.Value.ThisWeek.AvgDailyCalories);
        Assert.Equal(100, result.Value.ThisWeek.AvgProteins);
        Assert.Equal(60, result.Value.ThisWeek.AvgFats);
        Assert.Equal(250, result.Value.ThisWeek.AvgCarbs);
        Assert.Equal(2000, result.Value.ThisWeek.AvgDailyHydrationMl);
        Assert.Equal(2000, result.Value.LastWeek.AvgDailyCalories);
        Assert.Equal(2000, result.Value.LastWeek.AvgDailyHydrationMl);
        Assert.Equal(2000 * elapsedDays, result.Value.LastWeek.TotalCalories);
        Assert.Equal(elapsedDays, result.Value.LastWeek.HydrationDaysLogged);
    }

    [Fact]
    public async Task SparseWeek_KeepsDailyBreakdownAndUsesSeparateFoodAndWaterCoverage() {
        var user = User.Create("weekly-coverage@example.test", "hashed");
        DateTime start = Today.AddDays(-7);
        var monday = DateOnly.FromDateTime(start);
        ISender statistics = Substitute.For<ISender>();
        statistics.Send(Arg.Any<ReadMealNutritionStatisticsQuery>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                DateTime from = call.Arg<ReadMealNutritionStatisticsQuery>().DateFrom;
                return Result.Success<IReadOnlyList<MealNutritionStatisticsBucket>>([
                    .. new[] { 0, 2, 6 }.Select(i => new MealNutritionStatisticsBucket(
                        from.AddDays(i), from.AddDays(i + 1).AddTicks(-10), 2000, 100, 60, 250, 20,
                        TotalProteins: 100, TotalFats: 60, TotalCarbs: 250, BreakfastCalories: 480, LunchCalories: 700,
                        DinnerCalories: 600, SnackCalories: 140, MealCount: 6, TrackedDayCount: 1, OtherCalories: 80)),
                ]);
            });
        ISender hydration = Substitute.For<ISender>();
        hydration.Send(Arg.Any<ReadHydrationByDayQuery>(), Arg.Any<CancellationToken>())
            .Returns<IReadOnlyDictionary<DateOnly, long>>(call => {
                DateOnly first = call.Arg<ReadHydrationByDayQuery>().Days.FirstDate;
                return new Dictionary<DateOnly, long> { [first.AddDays(1)] = 2100, [first.AddDays(3)] = 1500 };
            });
        GetWeeklyCheckInQueryHandler handler = CreateHandler(statisticsReadService: statistics,
            hydrationEntryReadService: hydration, profileService: CreateProfileService(user));

        WeeklyCheckInModel model = ResultAssert.Success(await handler.Handle(
            new GetWeeklyCheckInQuery(user.Id.Value, monday), CancellationToken.None));

        WeekSummaryModel week = model.ThisWeek;
        Assert.Equal(3, week.DaysLogged);
        Assert.Equal(2, week.HydrationDaysLogged);
        Assert.Equal(18, week.MealsLogged);
        Assert.Equal(857.1, week.AvgDailyCalories);
        Assert.Equal(2000, week.AvgLoggedCalories);
        Assert.Equal(100, week.AvgLoggedProteins);
        Assert.Equal(60, week.AvgLoggedFats);
        Assert.Equal(250, week.AvgLoggedCarbs);
        Assert.Equal(1800, week.AvgLoggedHydrationMl);
        Assert.Equal(new WeekDayModel(monday.AddDays(2), 6, 2000, 480, 700, 600, 140, 80), week.Days[2]);
        Assert.False(week.Days[1].HasMeals);
        Assert.DoesNotContain("suggestion.low_protein", model.Suggestions, StringComparer.Ordinal);
        Assert.DoesNotContain("suggestion.drink_more_water", model.Suggestions, StringComparer.Ordinal);
    }
}
