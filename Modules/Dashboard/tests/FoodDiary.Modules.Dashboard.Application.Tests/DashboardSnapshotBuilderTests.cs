using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Results;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Models;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Common;
using FoodDiary.Modules.Dashboard.Application.Common;
using FoodDiary.Modules.Dashboard.Application.Services;
using FoodDiary.Modules.Statistics.Application.Models;
using FoodDiary.Modules.Statistics.Application.Queries.GetStatistics;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Mediator;
using Microsoft.Extensions.Logging.Abstractions;
using FoodDiary.Modules.Dashboard.Application.Models;

namespace FoodDiary.Modules.Dashboard.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class DashboardSnapshotBuilderTests {
    [Fact]
    public async Task CreateBuildContextAsync_WithUnavailableProfile_StopsBeforeReadingAnySections() {
        var userId = UserId.New();
        using var cancellation = new CancellationTokenSource();
        var error = new Error("Users.AccessDenied", "The profile is unavailable.");
        ISender sender = Substitute.For<ISender>();
        IDashboardReadService read = Substitute.For<IDashboardReadService>();
        IDashboardUserContextService users = Substitute.For<IDashboardUserContextService>();
        users.GetAccessibleDashboardUserAsync(userId, cancellation.Token, Arg.Any<DateOnly?>(), Arg.Any<DateOnly?>()).Returns(Result.Failure<DashboardUserContextModel>(error));
        var loader = new DashboardSectionDataLoader(sender, users, read);
        DashboardSnapshotRequest request = CreateRequest(userId.Value, Sections()) with { UseUserTimeZone = true };

        Result<DashboardBuildContext> result = await loader.CreateBuildContextAsync(request, cancellation.Token);

        ResultAssert.Failure(result);
        Assert.Same(error, result.Error);
        await users.Received(1).GetAccessibleDashboardUserAsync(userId, cancellation.Token, Arg.Any<DateOnly?>(), Arg.Any<DateOnly?>());
        Assert.Single(users.ReceivedCalls());
        Assert.Empty(read.ReceivedCalls());
        Assert.Empty(sender.ReceivedCalls());
    }

    [Fact]
    public async Task CreateBuildContextAsync_WithUnknownZone_StopsBeforeReadingTheProfileOrSections() {
        ISender sender = Substitute.For<ISender>();
        IDashboardReadService read = Substitute.For<IDashboardReadService>();
        IDashboardUserContextService users = Substitute.For<IDashboardUserContextService>();
        var loader = new DashboardSectionDataLoader(sender, users, read);
        DashboardSnapshotRequest request = CreateRequest(Guid.NewGuid(), Sections()) with { TimeZoneId = "FoodDiary/Unknown" };

        Result<DashboardBuildContext> result = await loader.CreateBuildContextAsync(request, CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Empty(users.ReceivedCalls());
        Assert.Empty(read.ReceivedCalls());
        Assert.Empty(sender.ReceivedCalls());
    }

    [Fact]
    public async Task CreateBuildContextAsync_RejectsPreloadedContextForAnotherUser() {
        var user = User.Create("dashboard-context@example.com", "hash");
        IDashboardUserContextService userContextService = Substitute.For<IDashboardUserContextService>();
        var loader = new DashboardSectionDataLoader(Substitute.For<ISender>(),
            userContextService,
            Substitute.For<IDashboardReadService>());
        DashboardSnapshotRequest request = CreateRequest(Guid.NewGuid(), Sections()) with { UserContext = CreateDashboardUserContext(user) };

        Result<DashboardBuildContext> result = await loader.CreateBuildContextAsync(request, CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("must match", result.Error.Message, StringComparison.Ordinal);
        await userContextService.DidNotReceiveWithAnyArgs().GetAccessibleDashboardUserAsync(default, default);
    }

    [Fact]
    public async Task CreateBuildContextAsync_WithPreloadedUser_DoesNotReloadProfile() {
        var user = User.Create("dashboard-preloaded@example.com", "hash");
        DashboardUserContextModel userContext = CreateDashboardUserContext(user);
        IDashboardUserContextService userContextService = Substitute.For<IDashboardUserContextService>();
        var loader = new DashboardSectionDataLoader(Substitute.For<ISender>(),
            userContextService,
            Substitute.For<IDashboardReadService>());
        DashboardSnapshotRequest request = CreateRequest(user.Id.Value, Sections()) with {
            UserContext = userContext,
        };

        Result<DashboardBuildContext> result = await loader.CreateBuildContextAsync(request, CancellationToken.None);

        DashboardBuildContext context = ResultAssert.Success(result);
        Assert.Same(userContext, context.CurrentUser);
        await userContextService.DidNotReceive().GetAccessibleDashboardUserAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>(), Arg.Any<DateOnly?>(), Arg.Any<DateOnly?>());
    }

    [Fact]
    public async Task BuildAsync_WithEmptyUserId_ReturnsValidationFailure() {
        DashboardSnapshotBuilder builder = CreateDashboardSnapshotBuilder(
            new StubSender(),
            new MissingUserContextService());

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            new DashboardSnapshotRequest(
                Guid.Empty,
                new DateTime(2026, 3, 28, 12, 0, 0, DateTimeKind.Utc),
                DateTo: null,
                "en",
                7,
                1,
                10),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("UserId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task BuildAsync_WithDateToBeforeDate_ReturnsValidationFailure() {
        var user = User.Create("dashboard-date-range@example.com", "hash");
        DashboardSnapshotBuilder builder = CreateDashboardSnapshotBuilder(
            new StubSender(),
            new AccessibleUserContextService(user));

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            new DashboardSnapshotRequest(
                user.Id.Value,
                new DateTime(2026, 3, 28, 12, 0, 0, DateTimeKind.Utc),
                new DateTime(2026, 3, 27, 12, 0, 0, DateTimeKind.Utc),
                "en",
                7,
                1,
                10),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("DateTo", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task BuildAsync_WithPeriodLongerThanOneYear_ReturnsValidationFailure() {
        var user = User.Create("dashboard-long-range@example.com", "hash");
        DashboardSnapshotBuilder builder = CreateDashboardSnapshotBuilder(
            new StubSender(),
            new AccessibleUserContextService(user));
        var dateFrom = new DateTime(2025, 1, 1, 12, 0, 0, DateTimeKind.Utc);

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            new DashboardSnapshotRequest(
                user.Id.Value,
                dateFrom,
                dateFrom.AddDays(366),
                "en",
                7,
                1,
                10),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("Validation.Invalid", result.Error.Code),
            () => Assert.Contains("366", result.Error.Message, StringComparison.Ordinal));
    }

    [Fact]
    public async Task BuildAsync_WithMaximumDate_ReturnsValidationFailureInsteadOfOverflowing() {
        var user = User.Create("dashboard-maximum-date@example.com", "hash");
        DashboardSnapshotBuilder builder = CreateBuilder(user, new StubSender());

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            new DashboardSnapshotRequest(
                user.Id.Value,
                DateTime.MaxValue.Date,
                DateTo: null,
                "en",
                7,
                1,
                10),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task BuildAsync_WithMinimumDateAndSingleDayTrend_ReturnsValidationFailureInsteadOfOverflowing() {
        var user = User.Create("dashboard-minimum-weekly-date@example.com", "hash");
        DashboardSnapshotBuilder builder = CreateBuilder(user, new ConfigurableDashboardSender());

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            new DashboardSnapshotRequest(
                user.Id.Value,
                DateTime.MinValue,
                DateTo: null,
                "en",
                TrendDays: 1,
                Page: 1,
                PageSize: 10),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("Validation.Invalid", result.Error.Code),
            () => Assert.Contains("weekly range", result.Error.Message, StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public async Task BuildAsync_WhenTimeZoneOffsetUnderflows_ReturnsValidationFailure() {
        var user = User.Create("dashboard-minimum-date@example.com", "hash");
        DashboardSnapshotBuilder builder = CreateBuilder(user, new StubSender());

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            new DashboardSnapshotRequest(
                user.Id.Value,
                DateTime.MinValue,
                DateTo: null,
                "en",
                7,
                1,
                10,
                TimeZoneOffsetMinutes: 60),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task BuildAsync_WithOutOfRangeTimeZoneOffset_ReturnsValidationFailureInsteadOfOverflowing() {
        var user = User.Create("dashboard-invalid-time-zone-offset@example.com", "hash");
        DashboardSnapshotBuilder builder = CreateBuilder(user, new StubSender());

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            new DashboardSnapshotRequest(
                user.Id.Value,
                new DateTime(2026, 8, 2, 0, 0, 0, DateTimeKind.Utc),
                DateTo: null,
                "en",
                7,
                1,
                10,
                TimeZoneOffsetMinutes: int.MaxValue),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("Validation.Invalid", result.Error.Code),
            () => Assert.Contains("TimeZoneOffsetMinutes", result.Error.Message, StringComparison.Ordinal));
    }

    [Fact]
    public async Task BuildAsync_WithPositiveTimeZoneOffset_UsesLocalCalendarDayUtcBoundaries() {
        var user = User.Create("dashboard-local-day@example.com", "hash");
        var sender = new ConfigurableDashboardSender();
        DashboardSnapshotBuilder builder = CreateBuilder(user, sender);

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            new DashboardSnapshotRequest(
                user.Id.Value,
                new DateTime(2026, 8, 2, 0, 0, 0, DateTimeKind.Utc),
                DateTo: null,
                "en",
                7,
                1,
                10,
                Sections: Sections(includeStatistics: true),
                TimeZoneOffsetMinutes: 240),
            CancellationToken.None);

        DashboardSnapshotModel snapshot = ResultAssert.Success(result);
        GetStatisticsQuery weeklyStatisticsQuery = Assert.Single(sender.StatisticsQueries);
        Assert.Multiple(
            () => Assert.Equal(new DateTime(2026, 8, 1, 20, 0, 0, DateTimeKind.Utc), snapshot.Date),
            () => Assert.Equal(new DateTime(2026, 7, 26, 20, 0, 0, DateTimeKind.Utc), weeklyStatisticsQuery.DateFrom),
            () => Assert.Equal(new DateTime(2026, 8, 2, 19, 59, 59, 999, DateTimeKind.Utc).AddTicks(9999), weeklyStatisticsQuery.DateTo));
    }

    [Fact]
    public async Task BuildAsync_WhenUserIsMissing_ReturnsAccessFailure() {
        var existingUser = User.Create("dashboard-existing@example.com", "hash");
        DashboardSnapshotBuilder builder = CreateDashboardSnapshotBuilder(
            new StubSender(),
            new AccessibleUserContextService(existingUser));

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            new DashboardSnapshotRequest(
                Guid.NewGuid(),
                new DateTime(2026, 3, 28, 12, 0, 0, DateTimeKind.Utc),
                DateTo: null,
                "en",
                7,
                1,
                10),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task BuildAsync_WithInvalidDashboardLayoutJson_ReturnsSnapshotWithoutLayout() {
        var user = User.Create("dashboard-invalid-layout@example.com", "hash");
        typeof(User).GetProperty(nameof(User.DashboardLayoutJson))!.SetValue(user, "{");
        DashboardSnapshotBuilder builder = CreateDashboardSnapshotBuilder(
            new StubSender(),
            new AccessibleUserContextService(user));

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            new DashboardSnapshotRequest(
                user.Id.Value,
                new DateTime(2026, 3, 28, 12, 0, 0, DateTimeKind.Utc),
                DateTo: null,
                "",
                TrendDays: 0,
                Page: 0,
                PageSize: 0,
                Sections: new DashboardSnapshotSections(
                    IncludeStatistics: false,
                    IncludeMeals: false,
                    IncludeWeight: false,
                    IncludeWaist: false,
                    IncludeHydration: false,
                    IncludeFasting: false,
                    IncludeAdvice: false,
                    IncludeLayout: true,
                    IncludeExercise: false,
                    IncludeTdee: false,
                    IncludeCycle: false)),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Null(result.Value.DashboardLayout);
        Assert.Equal(0, result.Value.CaloriesBurned);
    }

    [Fact]
    public async Task BuildAsync_ForPastDate_UsesMeasurementEntriesAvailableBySelectedDate() {
        var user = User.Create("dashboard-measurements@example.com", "hash");
        UserId userId = user.Id;
        var selectedDate = new DateTime(2026, 3, 20, 12, 0, 0, DateTimeKind.Utc);
        DateTime previousDate = selectedDate.AddDays(-1);
        IDashboardBodyReadService body = CreateBodyReader(new DashboardBodyReadModel(
            [new(selectedDate, 82), new(previousDate, 83)],
            [new(selectedDate, 91), new(previousDate, 92)], [], [], 0));
        DashboardSnapshotBuilder builder = CreateBuilder(user, new StubSender(), body);

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            new DashboardSnapshotRequest(
                userId.Value,
                selectedDate,
                DateTo: null,
                "en",
                7,
                1,
                10,
                new DashboardSnapshotSections(
                    IncludeStatistics: false,
                    IncludeMeals: false,
                    IncludeWeight: true,
                    IncludeWaist: true,
                    IncludeHydration: false,
                    IncludeFasting: false,
                    IncludeAdvice: false,
                    IncludeLayout: false,
                    IncludeExercise: false,
                    IncludeTdee: false,
                    IncludeCycle: false)),
            CancellationToken.None);

        ResultAssert.Success(result);
        await body.Received(1).GetBodyAsync(userId, Arg.Any<DateTime>(), Arg.Is<DateTime>(end => end.Date == selectedDate.Date),
            Arg.Any<DateTime>(), 1, includeWeight: true, includeWaist: true, includeHydration: false, Arg.Any<CancellationToken>(), Arg.Any<DashboardCalendarRange?>());
        Assert.Equal(82, result.Value.Weight.Latest?.WeightKg);
        Assert.Equal(83, result.Value.Weight.Previous?.WeightKg);
        Assert.Equal(91, result.Value.Waist.Latest?.CircumferenceCm);
        Assert.Equal(92, result.Value.Waist.Previous?.CircumferenceCm);
    }

    [Fact]
    public async Task BuildAsync_NormalizesMealPagingBeforeLoadingMeals() {
        var user = User.Create("dashboard-paging@example.com", "hash");
        IDashboardMealsReadService meals = CreateMealsReader();
        DashboardSnapshotBuilder builder = CreateBuilder(user, new StubSender(), meals: meals);

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            new DashboardSnapshotRequest(
                user.Id.Value,
                new DateTime(2026, 3, 28, 12, 0, 0, DateTimeKind.Utc),
                DateTo: null,
                "en",
                7,
                Page: 0,
                PageSize: 500,
                Sections: new DashboardSnapshotSections(
                    IncludeStatistics: false,
                    IncludeMeals: true,
                    IncludeWeight: false,
                    IncludeWaist: false,
                    IncludeHydration: false,
                    IncludeFasting: false,
                    IncludeAdvice: false,
                    IncludeLayout: false,
                    IncludeExercise: false,
                    IncludeTdee: false,
                    IncludeCycle: false)),
            CancellationToken.None);

        ResultAssert.Success(result);
        await meals.Received(1).GetMealsAsync(user.Id, 1, 100, Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task BuildAsync_WhenStatisticsQueryFails_ReturnsFailure() {
        var user = User.Create("dashboard-statistics-failure@example.com", "hash");
        var sender = new ConfigurableDashboardSender {
            FirstStatisticsError = Errors.Validation.Invalid("statistics", "Statistics failed."),
        };
        DashboardSnapshotBuilder builder = CreateBuilder(user, sender);

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            CreateRequest(user.Id.Value, Sections(includeStatistics: true)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Single(sender.StatisticsQueries);
    }

    [Fact]
    public async Task BuildAsync_ForMultipleDays_WhenWeeklyStatisticsQueryFails_ReturnsFailure() {
        var user = User.Create("dashboard-weekly-statistics-failure@example.com", "hash");
        var date = new DateTime(2026, 3, 28, 12, 0, 0, DateTimeKind.Utc);
        var sender = new ConfigurableDashboardSender {
            SecondStatisticsError = Errors.Validation.Invalid("weeklyStatistics", "Weekly statistics failed."),
        };
        DashboardSnapshotBuilder builder = CreateBuilder(user, sender);

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            CreateRequest(user.Id.Value, Sections(includeStatistics: true), date, date.AddDays(1)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Equal(2, sender.StatisticsQueries.Count);
        Assert.Equal(date.Date, sender.StatisticsQueries[1].DateFrom);
    }

    [Fact]
    public async Task BuildAsync_WhenMealsSectionFails_ReturnsFailure() {
        var user = User.Create("dashboard-meals-failure@example.com", "hash");
        Error error = Errors.Validation.Invalid("meals", "Meals failed.");
        DashboardSnapshotBuilder builder = CreateBuilder(user, new ConfigurableDashboardSender(), meals: CreateMealsReader(error));

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            CreateRequest(user.Id.Value, Sections(includeStatistics: true, includeMeals: true)),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Same(error, result.Error);
    }

    [Fact]
    public async Task BuildAsync_WithHydrationTotal_ScalesGoalToDateRange() {
        var user = User.Create("dashboard-hydration@example.com", "hash");
        user.UpdateGoals(waterGoal: 1800);
        var date = new DateTime(2026, 3, 28, 12, 0, 0, DateTimeKind.Utc);
        DashboardSnapshotBuilder builder = CreateBuilder(
            user,
            new ConfigurableDashboardSender(),
            CreateBodyReader(new DashboardBodyReadModel([], [], [], [], 1200)));

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            CreateRequest(user.Id.Value, Sections(includeHydration: true), date, date.AddDays(1)),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(result.Value.Hydration);
        Assert.Equal(1200, result.Value.Hydration!.TotalMl);
        Assert.Equal(3600, result.Value.Hydration.GoalMl);
    }

    [Fact]
    public async Task BuildAsync_WithReadModel_UsesFirstStatisticsBucket() {
        var user = User.Create("dashboard-read-model-statistics@example.com", "hash");
        user.UpdateGoals(proteinTarget: 110);
        DateTime date = new(2026, 3, 28, 0, 0, 0, DateTimeKind.Utc);
        DashboardReadModel readModel = new(
            [
                new DashboardStatisticsBucketReadModel(date, date, 1900, 100, 60, 210, 25),
                new DashboardStatisticsBucketReadModel(date.AddDays(1), date.AddDays(1), 2400, 150, 80, 260, 30),
            ],
            [],
            new DashboardBodyReadModel([], [], [], [], HydrationTotalMl: 0),
            new DashboardMealsReadModel([], Page: 1, Limit: 10, TotalPages: 0, TotalItems: 0));
        IDashboardReadService readService = Substitute.For<IDashboardReadService>();
        readService.GetSnapshotDataAsync(
                user.Id, Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<DateTime>(),
                Arg.Any<int>(), Arg.Any<int>(), Arg.Any<int>(), Arg.Any<DashboardReadSections>(), Arg.Any<CancellationToken>(), Arg.Any<DashboardCalendarRange>())
            .Returns(Result.Success(readModel));
        var builder = new DashboardSnapshotBuilder(Substitute.For<ISender>(),
            new AccessibleUserContextService(user),
            readService,
            NullLogger<DashboardSnapshotBuilder>.Instance);

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            CreateRequest(user.Id.Value, Sections(includeStatistics: true), date), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(1900, result.Value.Statistics.TotalCalories),
            () => Assert.Equal(100, result.Value.Statistics.AverageProteins),
            () => Assert.Equal(110, result.Value.Statistics.ProteinGoal));
    }

    [Fact]
    public async Task BuildAsync_ForDietologist_UsesOnlyRecordedDaysAndRespectsFastingAccess() {
        var user = User.Create("dashboard-read-model-statistics@example.com", "hash");
        user.UpdateGoals(proteinTarget: 110);
        DateTime date = new(2026, 3, 28, 0, 0, 0, DateTimeKind.Utc);
        DashboardReadModel readModel = new(
            [
                new DashboardStatisticsBucketReadModel(date, date.AddDays(6), 3800, 28, 16, 60, 7, TotalProteins: 200, TotalFats: 120, TotalCarbs: 420, TotalFiber: 50, TrackedDayCount: 2),
                new DashboardStatisticsBucketReadModel(date.AddDays(1), date.AddDays(1), 2400, 150, 80, 260, 30),
            ],
            [
                new DashboardStatisticsBucketReadModel(date, date, 1400, 50, 40, 160, 20, MealCount: 1),
                new DashboardStatisticsBucketReadModel(date.AddDays(1), date.AddDays(1), 2400, 150, 80, 260, 30, TrackedDayCount: 1),
            ],
            new DashboardBodyReadModel([], [], [], [], HydrationTotalMl: 0),
            new DashboardMealsReadModel([], Page: 1, Limit: 10, TotalPages: 0, TotalItems: 0));
        IDashboardReadService readService = Substitute.For<IDashboardReadService>();
        readService.GetSnapshotDataAsync(
                user.Id, Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<DateTime>(),
                Arg.Any<int>(), Arg.Any<int>(), Arg.Any<int>(), Arg.Any<DashboardReadSections>(), Arg.Any<CancellationToken>(), Arg.Any<DashboardCalendarRange>())
            .Returns(Result.Success(readModel));
        var builder = new DashboardSnapshotBuilder(Substitute.For<ISender>(),
            new AccessibleUserContextService(user),
            readService,
            NullLogger<DashboardSnapshotBuilder>.Instance);

        Result<DashboardSnapshotModel> result = await builder.BuildAsync(
            CreateRequest(user.Id.Value, Sections(includeStatistics: true), date, date.AddDays(6)) with { ForDietologist = true }, CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(3800, result.Value.Statistics.TotalCalories),
            () => Assert.Null(result.Value.RecentCompletedFasts),
            () => Assert.Equal(60, result.Value.Statistics.AverageFats),
            () => Assert.Equal(210, result.Value.Statistics.AverageCarbs),
            () => Assert.Equal(25, result.Value.Statistics.AverageFiber),
            () => Assert.Equal(100, result.Value.Statistics.AverageProteins),
            () => Assert.Equal(110, result.Value.Statistics.ProteinGoal));
    }

    private static DashboardSnapshotBuilder CreateBuilder(
        User user,
        ISender sender,
        IDashboardBodyReadService? body = null,
        IDashboardMealsReadService? meals = null) =>
        CreateDashboardSnapshotBuilder(sender, new AccessibleUserContextService(user), body, meals);

    private static DashboardSnapshotBuilder CreateDashboardSnapshotBuilder(
        ISender sender,
        IDashboardUserContextService dashboardUserContextService,
        IDashboardBodyReadService? body = null,
        IDashboardMealsReadService? meals = null) =>
        new(
            Substitute.For<ISender>(),
            dashboardUserContextService,
            new ComposedDashboardReadService(
                new SenderStatisticsFixture(sender),
                body ?? CreateBodyReader(new DashboardBodyReadModel([], [], [], [], 0)),
                meals ?? CreateMealsReader(),
                Substitute.For<IDashboardPeriodMetricsReadService>()),
            NullLogger<DashboardSnapshotBuilder>.Instance);

    private static IDashboardBodyReadService CreateBodyReader(DashboardBodyReadModel result) {
        IDashboardBodyReadService reader = Substitute.For<IDashboardBodyReadService>();
        reader.GetBodyAsync(Arg.Any<UserId>(), Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<int>(),
            Arg.Any<bool>(), Arg.Any<bool>(), Arg.Any<bool>(), Arg.Any<CancellationToken>(), Arg.Any<DashboardCalendarRange?>())
            .Returns(result);
        return reader;
    }

    private static IDashboardMealsReadService CreateMealsReader(Error? error = null) {
        IDashboardMealsReadService reader = Substitute.For<IDashboardMealsReadService>();
        reader.GetMealsAsync(Arg.Any<UserId>(), Arg.Any<int>(), Arg.Any<int>(), Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<CancellationToken>())
            .Returns(call => error is null
                ? Result.Success(new DashboardMealsReadModel([], call.ArgAt<int>(1), call.ArgAt<int>(2), 0, 0))
                : Result.Failure<DashboardMealsReadModel>(error));
        return reader;
    }

    private static DashboardSnapshotRequest CreateRequest(
        Guid userId,
        DashboardSnapshotSections sections,
        DateTime? date = null,
        DateTime? dateTo = null) =>
        new(
            userId,
            date ?? new DateTime(2026, 3, 28, 12, 0, 0, DateTimeKind.Utc),
            dateTo,
            "en",
            TrendDays: 7,
            Page: 1,
            PageSize: 10,
            Sections: sections);

    private static DashboardSnapshotSections Sections(
        bool includeStatistics = false,
        bool includeMeals = false,
        bool includeHydration = false) =>
        new(
            IncludeStatistics: includeStatistics,
            IncludeMeals: includeMeals,
            IncludeWeight: false,
            IncludeWaist: false,
            IncludeHydration: includeHydration,
            IncludeFasting: false,
            IncludeAdvice: false,
            IncludeLayout: false,
            IncludeExercise: false,
            IncludeTdee: false,
            IncludeCycle: false);

    private static DashboardUserContextModel CreateDashboardUserContext(User user) =>
        new(
            user.Id.Value,
            user.DashboardLayoutJson,
            user.DesiredWeightKg,
            user.DesiredWaistCm,
            user.HydrationGoal,
            user.WaterGoal,
            user.ProteinTarget,
            user.FatTarget,
            user.CarbTarget,
            user.FiberTarget,
            new UserCalorieSchedule(
                user.DailyCalorieTarget,
                user.CalorieCyclingEnabled,
                user.MondayCalories,
                user.TuesdayCalories,
                user.WednesdayCalories,
                user.ThursdayCalories,
                user.FridayCalories,
                user.SaturdayCalories,
                user.SundayCalories));

    [ExcludeFromCodeCoverage]
    private sealed class ConfigurableDashboardSender : ISender {
        public Error? FirstStatisticsError { get; init; }
        public Error? SecondStatisticsError { get; init; }
        public List<GetStatisticsQuery> StatisticsQueries { get; } = [];

        public Task Send<TRequest>(TRequest request, CancellationToken cancellationToken = default)
            where TRequest : IRequest =>
            throw new NotSupportedException();

        public Task<object?> Send(object request, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<TResponse> Send<TResponse>(IRequest<TResponse> request, CancellationToken cancellationToken = default) {
            if (request is GetStatisticsQuery statisticsQuery) {
                StatisticsQueries.Add(statisticsQuery);
                Error? error = StatisticsQueries.Count == 1 ? FirstStatisticsError : SecondStatisticsError;
                return error is not null
                    ? Task.FromResult((TResponse)(object)Result.Failure<IReadOnlyList<AggregatedStatisticsModel>>(error))
                    : Task.FromResult((TResponse)(object)Result.Success<IReadOnlyList<AggregatedStatisticsModel>>([
                        new AggregatedStatisticsModel(
                            statisticsQuery.DateFrom,
                            statisticsQuery.DateTo,
                            TotalCalories: 1800,
                            AverageProteins: 100,
                            AverageFats: 60,
                            AverageCarbs: 200,
                            AverageFiber: 25),
                    ]));
            }

            throw new NotSupportedException();
        }

        public IAsyncEnumerable<TResponse> CreateStream<TResponse>(IStreamRequest<TResponse> request, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public IAsyncEnumerable<object?> CreateStream(object request, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }

    [ExcludeFromCodeCoverage]
    private sealed class AccessibleUserContextService(User user) : IDashboardUserContextService {
        public Task<Result<DashboardUserContextModel>> GetAccessibleDashboardUserAsync(UserId userId, CancellationToken cancellationToken, DateOnly? goalsFrom = null, DateOnly? goalsTo = null) =>
            Task.FromResult(user.Id == userId
                ? Result.Success(ToDashboardUserContext(user))
                : Result.Failure<DashboardUserContextModel>(AuthenticationErrors.InvalidToken));

        public Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<Error?>(user.Id == userId ? null : AuthenticationErrors.InvalidToken);
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubSender : ISender {
        public Task Send<TRequest>(TRequest request, CancellationToken cancellationToken = default)
            where TRequest : IRequest =>
            throw new NotSupportedException();

        public Task<object?> Send(object request, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<TResponse> Send<TResponse>(IRequest<TResponse> request, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public IAsyncEnumerable<TResponse> CreateStream<TResponse>(IStreamRequest<TResponse> request, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public IAsyncEnumerable<object?> CreateStream(object request, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }

    [ExcludeFromCodeCoverage]
    private sealed class MissingUserContextService : IDashboardUserContextService {
        public Task<Result<DashboardUserContextModel>> GetAccessibleDashboardUserAsync(UserId userId, CancellationToken cancellationToken, DateOnly? goalsFrom = null, DateOnly? goalsTo = null) =>
            Task.FromResult(Result.Failure<DashboardUserContextModel>(AuthenticationErrors.InvalidToken));

        public Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<Error?>(AuthenticationErrors.InvalidToken);
    }

    private static DashboardUserContextModel ToDashboardUserContext(User user) =>
        new(
            user.Id.Value,
            user.DashboardLayoutJson,
            user.DesiredWeightKg,
            user.DesiredWaistCm,
            user.HydrationGoal,
            user.WaterGoal,
            user.ProteinTarget,
            user.FatTarget,
            user.CarbTarget,
            user.FiberTarget,
            new UserCalorieSchedule(
                user.DailyCalorieTarget,
                user.CalorieCyclingEnabled,
                user.MondayCalories,
                user.TuesdayCalories,
                user.WednesdayCalories,
                user.ThursdayCalories,
                user.FridayCalories,
                user.SaturdayCalories,
                user.SundayCalories));
}
