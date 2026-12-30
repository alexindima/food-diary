using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadMealNutritionStatistics;
using FoodDiary.Testing;
using FoodDiary.Mediator;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FluentValidation.Results;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Statistics.Application.Models;
using FoodDiary.Modules.Statistics.Application.Queries.GetStatistics;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Statistics.Application.Tests;

[ExcludeFromCodeCoverage]
public class StatisticsFeatureTests {
    [Fact]
    public async Task GetStatisticsQueryValidator_WithEmptyUserId_Fails() {
        var validator = new GetStatisticsQueryValidator();
        var query = new GetStatisticsQuery(Guid.Empty, DateTime.UtcNow.AddDays(-1), DateTime.UtcNow, 1);

        ValidationResult result = await validator.ValidateAsync(query);

        Assert.False(result.IsValid);
    }

    [Fact]
    public async Task GetStatisticsQueryValidator_WithUnsupportedTemporalRange_Fails() {
        var validator = new GetStatisticsQueryValidator();
        var from = new DateTime(2025, 1, 1);
        var query = new GetStatisticsQuery(Guid.NewGuid(), from, from.AddDays(366), int.MaxValue);

        ValidationResult result = await validator.ValidateAsync(query);

        Assert.Multiple(
            () => Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, nameof(query.DateTo), StringComparison.Ordinal)),
            () => Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, nameof(query.QuantizationDays), StringComparison.Ordinal)));
    }

    [Fact]
    public async Task GetStatisticsQueryHandler_WithDateFromAfterDateTo_ReturnsValidationError() {
        var user = User.Create("statistics-invalid-date-range@example.com", "hash");
        var handler = new GetStatisticsQueryHandler(new StaticStatisticsReadService([]), CreateCurrentUserAccessService(user));
        var query = new GetStatisticsQuery(user.Id.Value, DateTime.UtcNow, DateTime.UtcNow.AddDays(-1), 1);

        Result<IReadOnlyList<AggregatedStatisticsModel>> result = await handler.Handle(query, CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Theory]
    [InlineData(366, 1)]
    [InlineData(1, 367)]
    [InlineData(1, int.MaxValue)]
    public async Task GetStatisticsQueryHandler_WithUnsupportedTemporalRange_ReturnsValidationError(
        int periodDays,
        int quantizationDays) {
        var user = User.Create("statistics-unsupported-range@example.com", "hash");
        var handler = new GetStatisticsQueryHandler(new StaticStatisticsReadService([]), CreateCurrentUserAccessService(user));
        var from = new DateTime(2025, 1, 1, 0, 0, 0, DateTimeKind.Utc);

        Result<IReadOnlyList<AggregatedStatisticsModel>> result = await handler.Handle(
            new GetStatisticsQuery(user.Id.Value, from, from.AddDays(periodDays), quantizationDays),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task GetStatisticsQueryHandler_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new GetStatisticsQueryHandler(new StaticStatisticsReadService([]), CreateCurrentUserAccessService(user: null));
        var query = new GetStatisticsQuery(Guid.Empty, DateTime.UtcNow.AddDays(-1), DateTime.UtcNow, 1);

        Result<IReadOnlyList<AggregatedStatisticsModel>> result = await handler.Handle(query, CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetStatisticsQueryHandler_WithEmptyMeals_ReturnsSingleZeroBucket() {
        var user = User.Create("statistics-empty@example.com", "hash");
        var from = new DateTime(2026, 2, 1, 0, 0, 0, DateTimeKind.Utc);
        var to = new DateTime(2026, 2, 1, 0, 0, 0, DateTimeKind.Utc);
        var handler = new GetStatisticsQueryHandler(
            new StaticStatisticsReadService([new MealNutritionStatisticsBucket(from, to, 0, 0, 0, 0, 0)]),
            CreateCurrentUserAccessService(user));
        var query = new GetStatisticsQuery(user.Id.Value, from, to, 1);

        Result<IReadOnlyList<AggregatedStatisticsModel>> result = await handler.Handle(query, CancellationToken.None);

        ResultAssert.Success(result);
        AggregatedStatisticsModel bucket = Assert.Single(result.Value);
        Assert.Equal(0, bucket.TotalCalories);
        Assert.Equal(0, bucket.TotalProteins);
        Assert.Equal(0, bucket.TotalFats);
        Assert.Equal(0, bucket.TotalCarbs);
        Assert.Equal(0, bucket.TotalFiber);
        Assert.Equal(from, bucket.DateFrom);
    }

    [Fact]
    public async Task GetStatisticsQueryHandler_WithDeletedUser_ReturnsAccountDeleted() {
        var user = User.Create("statistics-deleted@example.com", "hash");
        user.DeleteAccount(DateTime.UtcNow);
        var handler = new GetStatisticsQueryHandler(new StaticStatisticsReadService([]), CreateCurrentUserAccessService(user));
        var query = new GetStatisticsQuery(user.Id.Value, DateTime.UtcNow.AddDays(-1), DateTime.UtcNow, 1);

        Result<IReadOnlyList<AggregatedStatisticsModel>> result = await handler.Handle(query, CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task GetStatisticsQueryHandler_WhenStatisticsReadFails_ReturnsFailure() {
        var user = User.Create("statistics-read-failure@example.com", "hash");
        DateTime from = new(2026, 2, 1, 0, 0, 0, DateTimeKind.Utc);
        DateTime to = new(2026, 2, 2, 0, 0, 0, DateTimeKind.Utc);
        ISender statisticsReadService = Substitute.For<ISender>();
        statisticsReadService
            .Send(Arg.Is<ReadMealNutritionStatisticsQuery>(query => query.UserId == user.Id && query.DateFrom == from && query.DateTo == to && query.QuantizationDays == 1), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Failure<IReadOnlyList<MealNutritionStatisticsBucket>>(
                Errors.Validation.Invalid("statistics", "Statistics unavailable."))));
        var handler = new GetStatisticsQueryHandler(statisticsReadService, CreateCurrentUserAccessService(user));

        Result<IReadOnlyList<AggregatedStatisticsModel>> result = await handler.Handle(
            new GetStatisticsQuery(user.Id.Value, from, to, 1),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
    }

    [Fact]
    public async Task GetStatisticsQueryHandler_WithMultiDayBucket_ReturnsTotalsAndDailyAverages() {
        var user = User.Create("statistics-multiday@example.com", "hash");
        var from = new DateTime(2026, 2, 1, 0, 0, 0, DateTimeKind.Utc);
        var to = new DateTime(2026, 2, 2, 23, 59, 59, DateTimeKind.Utc);
        var handler = new GetStatisticsQueryHandler(
            new StaticStatisticsReadService([new MealNutritionStatisticsBucket(
                from,
                to,
                TotalCalories: 1000,
                AverageProteins: 50,
                AverageFats: 25,
                AverageCarbs: 100,
                AverageFiber: 10,
                TotalProteins: 100,
                TotalFats: 50,
                TotalCarbs: 200,
                TotalFiber: 20,
                OtherCalories: 300) { HasIncompleteCaloriesOrMacros = true }]),
            CreateCurrentUserAccessService(user));
        var query = new GetStatisticsQuery(user.Id.Value, from, to, 2);

        Result<IReadOnlyList<AggregatedStatisticsModel>> result = await handler.Handle(query, CancellationToken.None);

        ResultAssert.Success(result);
        AggregatedStatisticsModel bucket = Assert.Single(result.Value);
        Assert.Equal(1000, bucket.TotalCalories);
        Assert.True(bucket.HasIncompleteCaloriesOrMacros);
        Assert.Equal(300, bucket.OtherCalories);
        Assert.Equal(100, bucket.TotalProteins);
        Assert.Equal(50, bucket.TotalFats);
        Assert.Equal(200, bucket.TotalCarbs);
        Assert.Equal(20, bucket.TotalFiber);
        Assert.Equal(50, bucket.AverageProteins);
        Assert.Equal(25, bucket.AverageFats);
        Assert.Equal(100, bucket.AverageCarbs);
        Assert.Equal(10, bucket.AverageFiber);
    }

    [Fact]
    public async Task GetStatisticsQueryHandler_WithLocalDayUtcBoundaries_GroupsMealsByRequestedBoundary() {
        var user = User.Create("statistics-boundaries@example.com", "hash");
        DateTime localDayStartUtc = new DateTimeOffset(2026, 5, 4, 0, 0, 0, TimeSpan.FromHours(4)).UtcDateTime;
        DateTime localDayEndUtc = new DateTimeOffset(2026, 5, 4, 23, 59, 59, 999, TimeSpan.FromHours(4)).UtcDateTime;
        var handler = new GetStatisticsQueryHandler(
            new StaticStatisticsReadService([new MealNutritionStatisticsBucket(
                localDayStartUtc,
                localDayEndUtc,
                TotalCalories: 946,
                AverageProteins: 59,
                AverageFats: 45,
                AverageCarbs: 76,
                AverageFiber: 7,
                TotalProteins: 59,
                TotalFats: 45,
                TotalCarbs: 76,
                TotalFiber: 7)]),
            CreateCurrentUserAccessService(user));
        var query = new GetStatisticsQuery(user.Id.Value, localDayStartUtc, localDayEndUtc, 1);

        Result<IReadOnlyList<AggregatedStatisticsModel>> result = await handler.Handle(query, CancellationToken.None);

        ResultAssert.Success(result);
        AggregatedStatisticsModel bucket = Assert.Single(result.Value);
        Assert.Equal(localDayStartUtc, bucket.DateFrom);
        Assert.Equal(localDayEndUtc, bucket.DateTo);
        Assert.Equal(946, bucket.TotalCalories);
        Assert.Equal(59, bucket.AverageProteins);
        Assert.Equal(45, bucket.AverageFats);
        Assert.Equal(76, bucket.AverageCarbs);
        Assert.Equal(7, bucket.AverageFiber);
        Assert.Equal(59, bucket.TotalProteins);
        Assert.Equal(45, bucket.TotalFats);
        Assert.Equal(76, bucket.TotalCarbs);
        Assert.Equal(7, bucket.TotalFiber);
    }

    [ExcludeFromCodeCoverage]
    private sealed class StaticStatisticsReadService(IReadOnlyList<MealNutritionStatisticsBucket> buckets) : RequestTestSender {
        public override Task<TResponse> Send<TResponse>(IRequest<TResponse> request, CancellationToken cancellationToken = default) =>
            Task.FromResult((TResponse)(object)Result.Success(buckets));
    }

    private static ICurrentUserAccessService CreateCurrentUserAccessService(User? user) {
        ICurrentUserAccessService service = Substitute.For<ICurrentUserAccessService>();
        service
            .EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                UserId userId = call.Arg<UserId>();
                Error? error = user switch {
                    null => AuthenticationErrors.InvalidToken,
                    { Id: var id } when id != userId => AuthenticationErrors.InvalidToken,
                    { DeletedAt: not null } => UserAuthenticationErrors.AccountDeleted,
                    _ => null,
                };
                return Task.FromResult(error);
            });

        return service;
    }
}
