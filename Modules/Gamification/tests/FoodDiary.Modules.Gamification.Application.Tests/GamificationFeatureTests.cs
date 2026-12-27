using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Application.Queries.ReadDistinctMealDates;
using FoodDiary.Modules.Meals.Application.Queries.ReadTotalMealCount;
using FoodDiary.Testing;
using FoodDiary.Modules.Meals.Application.Queries.ReadMealCount;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Gamification.Application.Queries.GetGamification;
using FoodDiary.Modules.Gamification.Application.Common;
using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using FoodDiary.Modules.Gamification.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Modules.Gamification.Application.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;

namespace FoodDiary.Modules.Gamification.Application.Tests;

[ExcludeFromCodeCoverage]
public partial class GamificationFeatureTests {
    private static readonly DateTime Today = new(2026, 4, 6, 0, 0, 0, DateTimeKind.Utc);

    [Fact]
    public async Task GetGamification_ReturnsProgressByMetricWithoutIssuingGrantsOrLosingEarnedBadges() {
        var user = User.Create("milestones@example.com", "hashed");
        IAchievementMetricReader metrics = Substitute.For<IAchievementMetricReader>();
        metrics.GetWaterDatesAsync(user.Id, Arg.Is<TimeZoneInfo>(zone => zone.Equals(TimeZoneInfo.Utc)), Arg.Any<CancellationToken>())
            .Returns([Today.AddDays(1), Today, Today.AddDays(-5)]);
        metrics.GetCompletedAcademyArticleCountAsync(user.Id, Arg.Any<CancellationToken>()).Returns(3);
        metrics.GetRecipeCountAsync(user.Id, Arg.Any<CancellationToken>()).Returns(2);
        IAchievementBadgeReader badges = CreateBadgeReader();
        badges.GetBadgesAsync(user.Id, Arg.Any<CancellationToken>()).Returns([
            new BadgeModel("custom", "other", 5, IsEarned: false) { Metric = AchievementMetric.TotalAcademyArticlesRead },
            new BadgeModel("days", "habits", 7, IsEarned: false) { Metric = AchievementMetric.TotalDiaryDays },
            new BadgeModel("water", "habits", 7, IsEarned: false) { Metric = AchievementMetric.TotalWaterDays },
            new BadgeModel("recipe", "habits", 1, IsEarned: false) { Metric = AchievementMetric.TotalRecipes },
            new BadgeModel("run", "streak", 7, IsEarned: false) { Metric = AchievementMetric.LongestStreak },
            new BadgeModel("earned", "meals", 50, IsEarned: true) { Metric = AchievementMetric.TotalMeals },
        ]);
        GetGamificationQueryHandler handler = CreateGamificationHandler(
            CreateMealRepository([Today, Today.AddDays(-3), Today.AddDays(-4), Today.AddDays(-5)]),
            CreateStatisticsReadService(), CreateUserProfileService(user), CreateCurrentUserAccessService(user), badges, metrics);

        GamificationModel result = ResultAssert.Success(await handler.Handle(
            new GetGamificationQuery(user.Id.Value, "Asia/Tbilisi"), CancellationToken.None));

        Assert.Equal(3, result.LongestStreak);
        Assert.Equal([3, 4, 2, 1, 1, 50], result.Badges.Select(badge => badge.Progress));
        Assert.Equal("earned", Assert.Single(result.Badges, badge => badge.IsEarned).Key);
    }

    [Fact]
    public async Task GetGamification_WithNullUserId_ReturnsFailure() {
        GetGamificationQueryHandler handler = CreateGamificationHandler(
            CreateMealRepository(), CreateStatisticsReadService(), CreateUserProfileService(user: null), CreateCurrentUserAccessService(user: null));

        Result<GamificationModel> result = await handler.Handle(
            new GetGamificationQuery(UserId: null), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetGamification_WhenUserNotFound_ReturnsFailure() {
        GetGamificationQueryHandler handler = CreateGamificationHandler(
            CreateMealRepository(), CreateStatisticsReadService(), CreateUserProfileService(user: null), CreateCurrentUserAccessService(user: null));

        Result<GamificationModel> result = await handler.Handle(
            new GetGamificationQuery(Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task GetGamification_WithValidUser_ReturnsModel() {
        var userId = UserId.New();
        var user = User.Create("user@example.com", "hashed");
        typeof(User).GetProperty(nameof(User.Id))!.SetValue(user, userId);

        IMealRepository mealRepo = CreateMealRepository([Today, Today.AddDays(-1), Today.AddDays(-2)], totalMealCount: 15);

        GetGamificationQueryHandler handler = CreateGamificationHandler(
            mealRepo, CreateStatisticsReadService(), CreateUserProfileService(user), CreateCurrentUserAccessService(user));

        Result<GamificationModel> result = await handler.Handle(
            new GetGamificationQuery(userId.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(3, result.Value.CurrentStreak);
        Assert.Equal(15, result.Value.TotalMealsLogged);
    }

    [Fact]
    public async Task GetGamification_WithNoMeals_ReturnsZeroStreaks() {
        var userId = UserId.New();
        var user = User.Create("user@example.com", "hashed");
        typeof(User).GetProperty(nameof(User.Id))!.SetValue(user, userId);

        GetGamificationQueryHandler handler = CreateGamificationHandler(
            CreateMealRepository(), CreateStatisticsReadService(), CreateUserProfileService(user), CreateCurrentUserAccessService(user));

        Result<GamificationModel> result = await handler.Handle(
            new GetGamificationQuery(userId.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(0, result.Value.CurrentStreak);
        Assert.Equal(0, result.Value.TotalMealsLogged);
    }

    [Fact]
    public async Task GetGamificationQueryHandler_IgnoresNonPositiveDailyCaloriesBuckets() {
        var userId = UserId.New();
        var user = User.Create("gamification-calories@example.com", "hashed");
        typeof(User).GetProperty(nameof(User.Id))!.SetValue(user, userId);
        user.UpdateGoals(dailyCalorieTarget: 2000);
        IReadOnlyList<MealNutritionStatisticsBucket> buckets = [
            CreateStatisticsBucket(Today.AddDays(-2), totalCalories: 1800),
            CreateStatisticsBucket(Today.AddDays(-1), totalCalories: 0),
            CreateStatisticsBucket(Today, totalCalories: -100),
        ];
        GetGamificationQueryHandler service = CreateGamificationHandler(
            CreateMealRepository([Today], totalMealCount: 1),
            CreateStatisticsReadService(buckets),
            CreateUserProfileService(user));

        Result<GamificationModel> result = await service.Handle(new GetGamificationQuery(userId.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.InRange(result.Value.WeeklyAdherence, 0.14, 0.15);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("FoodDiary/Unknown")]
    public async Task GetGamificationQueryHandler_WhenProfileFails_ReturnsProfileErrorBeforeCalendarError(string? zone) {
        var userId = UserId.New();
        IUserGamificationProfileReadService userProfileService = Substitute.For<IUserGamificationProfileReadService>();
        userProfileService
            .GetGamificationProfileAsync(userId, Arg.Any<CancellationToken>(), Arg.Any<DateOnly?>(), Arg.Any<DateOnly?>())
            .Returns(Task.FromResult(Result.Failure<UserGamificationProfileModel>(AuthenticationErrors.InvalidToken)));
        GetGamificationQueryHandler service = CreateGamificationHandler(
            CreateMealRepository(),
            CreateStatisticsReadService(),
            userProfileService);

        Result<GamificationModel> result = await service.Handle(new GetGamificationQuery(userId.Value, zone), CancellationToken.None);

        Assert.Single(userProfileService.ReceivedCalls());
        ResultAssert.Failure(result, "Authentication.InvalidToken");
    }

    [Fact]
    public async Task GetGamificationQueryHandler_WhenStatisticsFail_ReturnsFailure() {
        var userId = UserId.New();
        var user = User.Create("gamification-statistics-failure@example.com", "hashed");
        typeof(User).GetProperty(nameof(User.Id))!.SetValue(user, userId);
        IMealNutritionStatisticsReadService statisticsReadService = Substitute.For<IMealNutritionStatisticsReadService>();
        statisticsReadService
            .GetStatisticsAsync(userId, Today.AddDays(-6), Today.AddDays(1).AddTicks(-1), 1, Arg.Any<CancellationToken>(), TimeZoneInfo.Utc)
            .Returns(Task.FromResult(Result.Failure<IReadOnlyList<MealNutritionStatisticsBucket>>(
                Errors.Validation.Invalid("statistics", "Statistics unavailable."))));
        GetGamificationQueryHandler service = CreateGamificationHandler(
            CreateMealRepository(),
            statisticsReadService,
            CreateUserProfileService(user));

        Result<GamificationModel> result = await service.Handle(new GetGamificationQuery(userId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task GamificationUserProfileService_WithAccessibleUser_ReturnsProfile() {
        var user = User.Create("profile@example.com", "hashed");
        user.UpdateGoals(dailyCalorieTarget: 2100);
        IUserGamificationProfileReadService profileReadService = CreateGamificationProfileReadService(user);
        GetGamificationQueryHandler service = CreateGamificationHandler(CreateMealRepository(), CreateStatisticsReadService([CreateStatisticsBucket(Today, 2100)]), profileReadService);

        Result<GamificationModel> result = await service.Handle(new GetGamificationQuery(user.Id.Value), CancellationToken.None);

        GamificationModel profile = ResultAssert.Success(result);
        Assert.InRange(profile.WeeklyAdherence, 0.14, 0.15);
    }

    [Fact]
    public async Task GamificationUserProfileService_WithMissingUser_ReturnsInvalidToken() {
        IUserGamificationProfileReadService profileReadService = CreateGamificationProfileReadService(user: null);
        GetGamificationQueryHandler service = CreateGamificationHandler(CreateMealRepository(), CreateStatisticsReadService([CreateStatisticsBucket(Today, 2100)]), profileReadService);

        Result<GamificationModel> result = await service.Handle(new GetGamificationQuery(UserId.New().Value), CancellationToken.None);

        ResultAssert.Failure(result, "Authentication.InvalidToken");
    }

    [Theory]
    [InlineData(null)]
    [InlineData("UTC")]
    public async Task UtcCalendar_IncludesMealsThroughTheEndOfToday(string? zone) {
        var user = User.Create("utc-streak@example.test", "hash");
        user.UpdateGoals(dailyCalorieTarget: 2000);
        IMealRepository repository = CreateMealRepository([Today], 1);
        IMealNutritionStatisticsReadService statistics = CreateStatisticsReadService([CreateStatisticsBucket(Today, 2000)]);
        IAchievementMetricReader metrics = Substitute.For<IAchievementMetricReader>();
        GetGamificationQueryHandler handler = CreateGamificationHandler(repository, statistics, CreateGamificationProfileReadService(user), metrics: metrics);

        GamificationModel model = ResultAssert.Success(await handler.Handle(new GetGamificationQuery(user.Id.Value, zone), CancellationToken.None));

        Assert.Empty(metrics.ReceivedCalls());
        DateTime dayEnd = Today.AddDays(1).AddTicks(-1);
        await repository.Received(1).GetDistinctMealDatesAsync(user.Id, DateTime.UnixEpoch, dayEnd, Arg.Any<CancellationToken>(), TimeZoneInfo.Utc);
        await statistics.Received(1).GetStatisticsAsync(user.Id, Today.AddDays(-6), dayEnd, 1, Arg.Any<CancellationToken>(), TimeZoneInfo.Utc);
        Assert.Multiple(
            () => Assert.Equal(1, model.CurrentStreak),
            () => Assert.Equal(1, model.WeeklyGoalProgress?.MetDays));
    }

    [Fact]
    public async Task LocalCalendar_UsesBothLocalMealDaysForStreakAndNutritionTargets() {
        var user = User.Create("local-streak@example.test", "hash");
        IMealRepository repository = CreateMealRepository([Today, Today.AddDays(-1)], 2);
        repository.GetDistinctMealDatesAsync(Arg.Any<UserId>(), Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>(), Arg.Any<TimeZoneInfo?>()).Returns([Today, Today.AddDays(-1)]);
        IMealNutritionStatisticsReadService statistics = CreateStatisticsReadService();
        statistics.GetStatisticsAsync(Arg.Any<UserId>(), Arg.Any<DateTime>(), Arg.Any<DateTime>(), 1, Arg.Any<CancellationToken>(), Arg.Any<TimeZoneInfo?>())
            .Returns(Result.Success<IReadOnlyList<MealNutritionStatisticsBucket>>([CreateStatisticsBucket(Today.AddHours(-4), 2000)]));
        GetGamificationQueryHandler handler = CreateGamificationHandler(repository, statistics, CreateGamificationProfileReadService(user));
        GamificationModel model = ResultAssert.Success(await handler.Handle(new GetGamificationQuery(user.Id.Value, "Asia/Tbilisi"), CancellationToken.None));
        Assert.Equal(2, model.CurrentStreak);
        Assert.Equal(2, model.LongestStreak);
        await repository.Received(1).GetDistinctMealDatesAsync(user.Id, DateTime.UnixEpoch, Today.AddDays(1).AddHours(-4).AddTicks(-1), Arg.Any<CancellationToken>(), Arg.Is<TimeZoneInfo>(zone => zone.Id == "Asia/Tbilisi"));
        await statistics.Received(1).GetStatisticsAsync(user.Id, Today.AddDays(-6).AddHours(-4), Today.AddDays(1).AddHours(-4).AddTicks(-1), 1, Arg.Any<CancellationToken>(), Arg.Is<TimeZoneInfo>(zone => zone.Id == "Asia/Tbilisi"));
    }

    private static IMealRepository CreateMealRepository(
        IReadOnlyList<DateTime>? distinctDates = null,
        int totalMealCount = 0) {
        IMealRepository repository = Substitute.For<IMealRepository>();
        repository
            .GetDistinctMealDatesAsync(Arg.Any<UserId>(), Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>(), Arg.Any<TimeZoneInfo?>())
            .Returns(Task.FromResult(distinctDates ?? []));
        repository
            .GetTotalMealCountAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(totalMealCount));
        return repository;
    }

    private static GetGamificationQueryHandler CreateGamificationHandler(
        IMealActivityReadRepository mealRepository,
        IMealNutritionStatisticsReadService statisticsReadService,
        IUserGamificationProfileReadService userProfileService, ICurrentUserAccessService? access = null,
        IAchievementBadgeReader? badges = null, IAchievementMetricReader? metrics = null) =>
        new(
            CreateMealActivitySender(mealRepository),
            statisticsReadService,
            userProfileService,
            badges ?? CreateBadgeReader(),
            metrics ?? Substitute.For<IAchievementMetricReader>(),
            new StubDateTimeProvider(), access ?? Substitute.For<ICurrentUserAccessService>());

    private static ISender CreateMealActivitySender(IMealActivityReadRepository repository) =>
        RequestTestSender.Create(new ReadMealCountQueryHandler(repository), new ReadDistinctMealDatesQueryHandler(repository),
            new ReadTotalMealCountQueryHandler(repository));

    private static IAchievementBadgeReader CreateBadgeReader() {
        IAchievementBadgeReader service = Substitute.For<IAchievementBadgeReader>();
        service.GetBadgesAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<IReadOnlyList<BadgeModel>>([]));
        return service;
    }

    private static IMealNutritionStatisticsReadService CreateStatisticsReadService(
        IReadOnlyList<MealNutritionStatisticsBucket>? buckets = null) {
        IMealNutritionStatisticsReadService service = Substitute.For<IMealNutritionStatisticsReadService>();
        service
            .GetStatisticsAsync(Arg.Any<UserId>(), Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<int>(), Arg.Any<CancellationToken>(), Arg.Any<TimeZoneInfo?>())
            .Returns(Task.FromResult(Result.Success<IReadOnlyList<MealNutritionStatisticsBucket>>(buckets ?? [])));
        return service;
    }

    private static MealNutritionStatisticsBucket CreateStatisticsBucket(DateTime date, double totalCalories) =>
        new(date, date.AddDays(1), totalCalories, AverageProteins: 0, AverageFats: 0, AverageCarbs: 0, AverageFiber: 0);

    private static IUserGamificationProfileReadService CreateGamificationProfileReadService(User? user) {
        IUserGamificationProfileReadService service = Substitute.For<IUserGamificationProfileReadService>();
        service
            .GetGamificationProfileAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>(), Arg.Any<DateOnly?>(), Arg.Any<DateOnly?>())
            .Returns(call => {
                UserId userId = call.Arg<UserId>();
                return Task.FromResult(user is not null && user.Id == userId
                    ? Result.Success(new UserGamificationProfileModel(new UserCalorieSchedule(
                        user.DailyCalorieTarget, user.CalorieCyclingEnabled,
                        user.MondayCalories, user.TuesdayCalories, user.WednesdayCalories,
                        user.ThursdayCalories, user.FridayCalories, user.SaturdayCalories, user.SundayCalories)))
                    : Result.Failure<UserGamificationProfileModel>(AuthenticationErrors.InvalidToken));
            });
        return service;
    }

    private static IUserGamificationProfileReadService CreateUserProfileService(User? user) =>
        CreateGamificationProfileReadService(user);

    private static ICurrentUserAccessService CreateCurrentUserAccessService(User? user) {
        ICurrentUserAccessService service = Substitute.For<ICurrentUserAccessService>();
        service
            .EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                UserId id = call.Arg<UserId>();
                if (user is null || user.Id != id) {
                    return Task.FromResult<Error?>(AuthenticationErrors.InvalidToken);
                }

                return Task.FromResult(user.DeletedAt is null ? null : UserAuthenticationErrors.AccountDeleted);
            });
        return service;
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubDateTimeProvider : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(Today);
    }
}
