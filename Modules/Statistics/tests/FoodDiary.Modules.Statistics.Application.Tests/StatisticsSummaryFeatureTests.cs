using FoodDiary.Modules.Meals.Contracts.Queries.ReadMealNutritionStatistics;
using FoodDiary.Testing;
using FoodDiary.Mediator;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Queries.ReadWaistSummaries;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Queries.ReadWeightSummaries;
using FluentValidation.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Statistics.Application.Models;
using FoodDiary.Modules.Statistics.Application.Queries.GetStatisticsSummary;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Statistics.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class StatisticsSummaryFeatureTests {
    [Theory]
    [InlineData(-840)]
    [InlineData(240)]
    [InlineData(840)]
    public async Task GetStatisticsSummaryQueryValidator_With366ShiftedDays_RequiresCalendarContext(int offsetMinutes) {
        DateTime from = new DateTime(2024, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddMinutes(-offsetMinutes);
        var query = new GetStatisticsSummaryQuery(Guid.NewGuid(), from, from.AddDays(366).AddTicks(-1), 30);

        var validator = new GetStatisticsSummaryQueryValidator();
        // Without a zone or calendar labels the UTC fallback covers 367 distinct dates.
        ValidationResult ambiguous = await validator.ValidateAsync(query);
        Assert.Contains(ambiguous.Errors, error => string.Equals(error.PropertyName, nameof(query.BodyDateFrom), StringComparison.Ordinal));
        Assert.True((await validator.ValidateAsync(query with {
            BodyDateFrom = new DateOnly(2024, 1, 1),
            BodyDateTo = new DateOnly(2024, 12, 31),
        })).IsValid);
    }

    [Fact]
    public async Task GetStatisticsSummaryQueryValidator_WithNonPositiveQuantization_Fails() {
        var validator = new GetStatisticsSummaryQueryValidator();
        var query = new GetStatisticsSummaryQuery(Guid.NewGuid(), DateTime.UtcNow.AddDays(-1), DateTime.UtcNow, 0);

        ValidationResult result = await validator.ValidateAsync(query);

        Assert.False(result.IsValid);
    }

    [Fact]
    public async Task GetStatisticsSummaryQueryValidator_WithExcessivePeriodAndQuantization_Fails() {
        var validator = new GetStatisticsSummaryQueryValidator();
        var from = new DateTime(2025, 1, 1);
        var query = new GetStatisticsSummaryQuery(Guid.NewGuid(), from, from.AddDays(366), int.MaxValue);

        ValidationResult result = await validator.ValidateAsync(query);

        Assert.Multiple(
            () => Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, nameof(query.DateTo), StringComparison.Ordinal)),
            () => Assert.Contains(result.Errors, error => string.Equals(error.PropertyName, nameof(query.QuantizationDays), StringComparison.Ordinal)));
    }

    [Fact]
    public async Task GetStatisticsSummaryQueryHandler_ReturnsNutritionWeightAndWaist() {
        var user = User.Create("statistics-summary@example.com", "hash");
        var from = new DateTime(2026, 8, 1, 0, 0, 0, DateTimeKind.Utc);
        var to = new DateTime(2026, 8, 7, 23, 59, 59, DateTimeKind.Utc);
        ISender statisticsReadService = Substitute.For<ISender>();
        ISender weightReadService = Substitute.For<ISender>();
        ISender waistReadService = Substitute.For<ISender>();
        statisticsReadService
            .Send(Arg.Is<ReadMealNutritionStatisticsQuery>(query => query.UserId == user.Id && query.DateFrom == from && query.DateTo == to && query.QuantizationDays == 1), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Success<IReadOnlyList<MealNutritionStatisticsBucket>>([
                new MealNutritionStatisticsBucket(from, to, 1800, 120, 70, 160, 20),
            ])));
        weightReadService.Send(new ReadWeightSummariesQuery(UserId: user.Id, DateFrom: from.Date, DateTo: to.Date, QuantizationDays: 1), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<IReadOnlyList<WeightEntrySummaryModel>>([new WeightEntrySummaryModel(from.Date, to.Date, 75.3)]));
        waistReadService.Send(new ReadWaistSummariesQuery(UserId: user.Id, DateFrom: from.Date, DateTo: to.Date, QuantizationDays: 1), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<IReadOnlyList<WaistEntrySummaryModel>>([new WaistEntrySummaryModel(from.Date, to.Date, 82.1)]));
        var handler = new GetStatisticsSummaryQueryHandler(RequestTestSender.Route((statisticsReadService, [typeof(ReadMealNutritionStatisticsQuery)]), (RequestTestSender.Route((weightReadService, [typeof(ReadWeightSummariesQuery)]), (waistReadService, [typeof(ReadWaistSummariesQuery)])), [typeof(ReadWeightSummariesQuery), typeof(ReadWaistSummariesQuery)])), CreateCurrentUserAccessService(), new TestReadSnapshot(), Substitute.For<IUserDiaryGoalsReadService>());

        Result<StatisticsSummaryModel> result = await handler.Handle(
            new GetStatisticsSummaryQuery(user.Id.Value, from, to, 1),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Empty(result.Value.Days),
            () => Assert.Equal(1800, Assert.Single(result.Value.Nutrition).TotalCalories),
            () => Assert.Equal(75.3, Assert.Single(result.Value.Weight).AverageWeightKg),
            () => Assert.Equal(82.1, Assert.Single(result.Value.Waist).AverageCircumferenceCm));

        weightReadService.ClearReceivedCalls();
        waistReadService.ClearReceivedCalls();
        Result<StatisticsSummaryModel> comparison = await handler.Handle(
            new GetStatisticsSummaryQuery(user.Id.Value, from, to, 1, IncludeBodyMetrics: false),
            CancellationToken.None);
        ResultAssert.Success(comparison);
        Assert.Equal(result.Value.Nutrition, comparison.Value.Nutrition);
        Assert.Empty(comparison.Value.Weight);
        Assert.Empty(comparison.Value.Waist);
        Assert.Empty(weightReadService.ReceivedCalls());
        Assert.Empty(waistReadService.ReceivedCalls());
    }

    [Fact]
    public async Task GetStatisticsSummaryQueryHandler_WhenCurrentUserAccessFails_ReturnsFailureWithoutReadingStatistics() {
        ISender statisticsReadService = Substitute.For<ISender>();
        ISender weightReadService = Substitute.For<ISender>();
        ISender waistReadService = Substitute.For<ISender>();
        ICurrentUserAccessService accessService = Substitute.For<ICurrentUserAccessService>();
        Error accessError = Errors.Validation.Invalid("UserId", "Access denied.");
        accessService
            .EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<Error?>(accessError));
        var handler = new GetStatisticsSummaryQueryHandler(RequestTestSender.Route((statisticsReadService, [typeof(ReadMealNutritionStatisticsQuery)]), (RequestTestSender.Route((weightReadService, [typeof(ReadWeightSummariesQuery)]), (waistReadService, [typeof(ReadWaistSummariesQuery)])), [typeof(ReadWeightSummariesQuery), typeof(ReadWaistSummariesQuery)])), accessService, new TestReadSnapshot(), Substitute.For<IUserDiaryGoalsReadService>());

        Result<StatisticsSummaryModel> result = await handler.Handle(
            new GetStatisticsSummaryQuery(Guid.NewGuid(), DateTime.UtcNow.AddDays(-1), DateTime.UtcNow, 1),
            CancellationToken.None);

        ResultAssert.Failure(result, accessError.Code);
        await statisticsReadService.DidNotReceiveWithAnyArgs().Send(Arg.Is<ReadMealNutritionStatisticsQuery>(query => query.UserId == default && query.DateFrom == default && query.DateTo == default && query.QuantizationDays == default), default);
    }

    [Fact]
    public async Task GetStatisticsSummaryQueryHandler_WhenDateRangeIsInverted_ReturnsValidationFailure() {
        var handler = new GetStatisticsSummaryQueryHandler(RequestTestSender.Route((Substitute.For<ISender>(), [typeof(ReadMealNutritionStatisticsQuery)]), (RequestTestSender.Route((Substitute.For<ISender>(), [typeof(ReadWeightSummariesQuery)]), (Substitute.For<ISender>(), [typeof(ReadWaistSummariesQuery)])), [typeof(ReadWeightSummariesQuery), typeof(ReadWaistSummariesQuery)])), CreateCurrentUserAccessService(), new TestReadSnapshot(), Substitute.For<IUserDiaryGoalsReadService>());
        DateTime date = DateTime.UtcNow;

        Result<StatisticsSummaryModel> result = await handler.Handle(
            new GetStatisticsSummaryQuery(Guid.NewGuid(), date, date.AddDays(-1), 1),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Contains(nameof(GetStatisticsSummaryQuery.DateFrom), result.Error.Details!.Keys, StringComparer.Ordinal);
    }

    [Fact]
    public async Task GetStatisticsSummaryQueryHandler_WhenQuantizationIsNonPositive_ReturnsValidationFailure() {
        var handler = new GetStatisticsSummaryQueryHandler(RequestTestSender.Route((Substitute.For<ISender>(), [typeof(ReadMealNutritionStatisticsQuery)]), (RequestTestSender.Route((Substitute.For<ISender>(), [typeof(ReadWeightSummariesQuery)]), (Substitute.For<ISender>(), [typeof(ReadWaistSummariesQuery)])), [typeof(ReadWeightSummariesQuery), typeof(ReadWaistSummariesQuery)])), CreateCurrentUserAccessService(), new TestReadSnapshot(), Substitute.For<IUserDiaryGoalsReadService>());

        Result<StatisticsSummaryModel> result = await handler.Handle(
            new GetStatisticsSummaryQuery(Guid.NewGuid(), DateTime.UtcNow.AddDays(-1), DateTime.UtcNow, 0),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Contains(nameof(GetStatisticsSummaryQuery.QuantizationDays), result.Error.Details!.Keys, StringComparer.Ordinal);
    }

    [Theory]
    [InlineData(366, 1)]
    [InlineData(1, 367)]
    [InlineData(1, int.MaxValue)]
    public async Task GetStatisticsSummaryQueryHandler_WhenTemporalRangeIsUnsupported_ReturnsValidationFailure(
        int periodDays,
        int quantizationDays) {
        var handler = new GetStatisticsSummaryQueryHandler(RequestTestSender.Route((Substitute.For<ISender>(), [typeof(ReadMealNutritionStatisticsQuery)]), (RequestTestSender.Route((Substitute.For<ISender>(), [typeof(ReadWeightSummariesQuery)]), (Substitute.For<ISender>(), [typeof(ReadWaistSummariesQuery)])), [typeof(ReadWeightSummariesQuery), typeof(ReadWaistSummariesQuery)])), CreateCurrentUserAccessService(), new TestReadSnapshot(), Substitute.For<IUserDiaryGoalsReadService>());
        var from = new DateTime(2025, 1, 1, 0, 0, 0, DateTimeKind.Utc);

        Result<StatisticsSummaryModel> result = await handler.Handle(
            new GetStatisticsSummaryQuery(Guid.NewGuid(), from, from.AddDays(periodDays), quantizationDays),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
    }

    [Fact]
    public async Task GetStatisticsSummaryQueryHandler_WhenStatisticsReadFails_ReturnsFailureWithoutReadingBodyMeasurements() {
        ISender statisticsReadService = Substitute.For<ISender>();
        ISender weightReadService = Substitute.For<ISender>();
        ISender waistReadService = Substitute.For<ISender>();
        var error = new Error("Statistics.Unavailable", "Statistics unavailable.");
        statisticsReadService
            .Send(Arg.Is<ReadMealNutritionStatisticsQuery>(query => query.QuantizationDays == 1), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Failure<IReadOnlyList<MealNutritionStatisticsBucket>>(error)));
        var handler = new GetStatisticsSummaryQueryHandler(RequestTestSender.Route((statisticsReadService, [typeof(ReadMealNutritionStatisticsQuery)]), (RequestTestSender.Route((weightReadService, [typeof(ReadWeightSummariesQuery)]), (waistReadService, [typeof(ReadWaistSummariesQuery)])), [typeof(ReadWeightSummariesQuery), typeof(ReadWaistSummariesQuery)])), CreateCurrentUserAccessService(), new TestReadSnapshot(), Substitute.For<IUserDiaryGoalsReadService>());

        Result<StatisticsSummaryModel> result = await handler.Handle(
            new GetStatisticsSummaryQuery(Guid.NewGuid(), DateTime.UtcNow.AddDays(-1), DateTime.UtcNow, 1),
            CancellationToken.None);

        ResultAssert.Failure(result, error.Code);
        await weightReadService.DidNotReceiveWithAnyArgs().Send(new ReadWeightSummariesQuery(UserId: default, DateFrom: default, DateTo: default, QuantizationDays: default), default);
        await waistReadService.DidNotReceiveWithAnyArgs().Send(new ReadWaistSummariesQuery(UserId: default, DateFrom: default, DateTo: default, QuantizationDays: default), default);
    }

    private static ICurrentUserAccessService CreateCurrentUserAccessService() {
        ICurrentUserAccessService service = Substitute.For<ICurrentUserAccessService>();
        service
            .EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<Error?>(null));

        return service;
    }
}
