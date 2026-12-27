using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Statistics.Application.Mappings;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadMealNutritionStatistics;
using FoodDiary.Mediator;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Queries.ReadWaistSummaries;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Queries.ReadWeightSummaries;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationTimeBands;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Statistics.Application.Common;
using FoodDiary.Modules.Statistics.Application.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Statistics.Application.Queries.GetStatisticsSummary;

public sealed class GetStatisticsSummaryQueryHandler(
    ISender sender, ICurrentUserAccessService currentUserAccessService, IReadSnapshotExecutor snapshots,
    IUserDiaryGoalsReadService reportGoals)
    : IQueryHandler<GetStatisticsSummaryQuery, Result<StatisticsSummaryModel>> {
    private static readonly ReadSnapshotBudget Budget = new(TimeSpan.FromSeconds(15), MaximumQueries: 16);

    public Task<Result<StatisticsSummaryModel>> Handle(
        GetStatisticsSummaryQuery request,
        CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(Budget, token => ReadSnapshotAsync(request, token), cancellationToken);

    private async Task<Result<StatisticsSummaryModel>> ReadSnapshotAsync(
        GetStatisticsSummaryQuery request, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            request.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<StatisticsSummaryModel>(userIdResult);
        }

        if (request.DateFrom > request.DateTo) {
            return Result.Failure<StatisticsSummaryModel>(
                Errors.Validation.Invalid(nameof(request.DateFrom), "DateFrom must be earlier than DateTo"));
        }

        if (!StatisticsCalendarRangePolicy.IsTimeZoneValid(request.TimeZoneId)) {
            return Result.Failure<StatisticsSummaryModel>(
                Errors.Validation.Invalid(nameof(request.TimeZoneId), "Provide a valid calendar time zone."));
        }

        if (!StatisticsCalendarRangePolicy.IsPeriodWithinLimit(request.DateFrom, request.DateTo, request.TimeZoneId)) {
            return Result.Failure<StatisticsSummaryModel>(
                Errors.Validation.Invalid(
                    nameof(request.DateTo),
                    $"The period must not exceed {TemporalRangePolicy.MaxPeriodDays} days."));
        }

        if (!TemporalRangePolicy.IsQuantizationValid(request.QuantizationDays)) {
            return Result.Failure<StatisticsSummaryModel>(
                Errors.Validation.Invalid(
                    nameof(request.QuantizationDays),
                    $"Value must be between 1 and {TemporalRangePolicy.MaxQuantizationDays}."));
        }

        var bodyPeriod = StatisticsBodyPeriod.TryResolve(request.BodyDateFrom, request.BodyDateTo,
            request.DateFrom, request.DateTo, request.TimeZoneId);
        if (bodyPeriod is null) {
            return Result.Failure<StatisticsSummaryModel>(Errors.Validation.Invalid(
                nameof(request.BodyDateFrom), "Provide both body dates in ascending order within the allowed period."));
        }

        UserId userId = userIdResult.Value;
        var statisticsPeriod = StatisticsInstantPeriod.FromRequest(request.DateFrom, request.DateTo, request.TimeZoneId);

        Result<IReadOnlyList<MealNutritionStatisticsBucket>> statisticsResult = await sender.Send(new ReadMealNutritionStatisticsQuery(
            userId,
            statisticsPeriod.From,
            statisticsPeriod.To,
            request.QuantizationDays,
            statisticsPeriod.TimeZoneId),
            cancellationToken);
        if (statisticsResult.IsFailure) {
            return Result.Failure<StatisticsSummaryModel>(statisticsResult.Error);
        }

        IReadOnlyList<StatisticsDayModel> days = [];
        // Only calendar-day summaries have an unambiguous local date and daily goal.
        if (request.QuantizationDays == 1 && statisticsPeriod.TimeZoneId is { } zoneId && statisticsResult.Value.Count > 0) {
            Result<IReadOnlyList<StatisticsDayModel>> daily = await ReadDaysAsync(
                userId, statisticsPeriod, zoneId, statisticsResult.Value, cancellationToken);
            if (daily.IsFailure) {
                return Result.Failure<StatisticsSummaryModel>(daily.Error);
            }
            days = daily.Value;
        }

        if (!request.IncludeBodyMetrics) {
            return Result.Success(new StatisticsSummaryModel(
                [.. statisticsResult.Value.Select(StatisticsMappings.ToModel)], [], []) { Days = days });
        }

        IReadOnlyList<WeightEntrySummaryModel> weight = await sender.Send(new ReadWeightSummariesQuery(UserId: userId, DateFrom: bodyPeriod.From, DateTo: bodyPeriod.To, QuantizationDays: request.QuantizationDays), cancellationToken);
        IReadOnlyList<WaistEntrySummaryModel> waist = await sender.Send(new ReadWaistSummariesQuery(UserId: userId, DateFrom: bodyPeriod.From, DateTo: bodyPeriod.To, QuantizationDays: request.QuantizationDays), cancellationToken);

        return Result.Success(new StatisticsSummaryModel(
            [.. statisticsResult.Value.Select(StatisticsMappings.ToModel)],
            weight,
            waist) { Days = days });
    }

    private async Task<Result<IReadOnlyList<StatisticsDayModel>>> ReadDaysAsync(
        UserId userId, StatisticsInstantPeriod period, string zoneId,
        IReadOnlyList<MealNutritionStatisticsBucket> buckets, CancellationToken cancellationToken) {
        var zone = TimeZoneInfo.FindSystemTimeZoneById(zoneId);
        Result<UserReportGoalsModel> profile = await reportGoals.GetReportGoalsAsync(
            userId, LocalCalendar.DateAt(period.From, zone), LocalCalendar.DateAt(period.To, zone), cancellationToken);
        if (profile.IsFailure) {
            return Result.Failure<IReadOnlyList<StatisticsDayModel>>(profile.Error);
        }
        if (profile.Value.Id != userId.Value) {
            return Result.Failure<IReadOnlyList<StatisticsDayModel>>(
                new Error("Statistics.ProfileNotFound", "Profile was not found.", ErrorKind.NotFound));
        }

        IReadOnlyDictionary<DateOnly, IReadOnlyList<long>> water = await sender.Send(
            new ReadHydrationTimeBandsQuery(userId, period.From, period.To, zoneId), cancellationToken);
        var days = new List<StatisticsDayModel>(buckets.Count);
        foreach (MealNutritionStatisticsBucket bucket in buckets) {
            DateOnly date = LocalCalendar.DateAt(bucket.DateFrom, zone);
            UserDailyGoals goals = profile.Value.GetGoalsForDate(date);
            IReadOnlyList<long>? bands = water.GetValueOrDefault(date);
            days.Add(new StatisticsDayModel(
                date, goals.CalorieSchedule.GetReportTargetForDate(date),
                goals.ProteinTarget, goals.FatTarget, goals.CarbTarget, goals.FiberTarget, goals.EffectiveWaterGoal,
                bands?.Sum(), bands ?? [0, 0, 0, 0, 0],
                [.. bucket.Meals.Select(static meal => new StatisticsMealModel(
                    meal.Type, meal.MealCount, meal.Calories, meal.Proteins, meal.Fats, meal.Carbs, meal.Fiber))]));
        }
        return Result.Success<IReadOnlyList<StatisticsDayModel>>(days);
    }
}
