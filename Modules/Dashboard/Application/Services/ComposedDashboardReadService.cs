using FoodDiary.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Common;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Models;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dashboard.Application.Services;

internal sealed class ComposedDashboardReadService(
    IDashboardStatisticsReadService statisticsReadService,
    IDashboardBodyReadService bodyReadService,
    IDashboardMealsReadService mealsReadService,
    IDashboardPeriodMetricsReadService metricsReadService) : IDashboardReadService {
    public async Task<Result<DashboardReadModel>> GetSnapshotDataAsync(
        UserId userId,
        DateTime dayStart,
        DateTime dayEnd,
        DateTime trendStart,
        int periodDays,
        int page,
        int pageSize,
        DashboardReadSections sections,
        CancellationToken cancellationToken = default,
        DashboardCalendarRange? calendar = null) {
        DateTime weeklyFrom = dayStart;
        if (periodDays == 1 && !TemporalRangePolicy.TryAddDays(dayStart, -6, out weeklyFrom)) {
            return Result.Failure<DashboardReadModel>(
                Errors.Validation.Invalid(nameof(dayStart), "Dashboard weekly range is outside the supported date range."));
        }

        if (periodDays == 1 && calendar is not null) {
            try {
                weeklyFrom = LocalCalendar.StartOfDayUtc(
                    DateOnly.FromDateTime(calendar.Date).AddDays(-6), calendar.TimeZone);
            } catch (ArgumentOutOfRangeException) {
                return Result.Failure<DashboardReadModel>(Errors.Validation.Invalid(nameof(dayStart), "Weekly range is outside supported boundaries."));
            }
        }

        var statistics =
            Result.Success<IReadOnlyList<DashboardStatisticsBucketReadModel>>([]);
        var weeklyStatistics =
            Result.Success<IReadOnlyList<DashboardStatisticsBucketReadModel>>([]);
        if (sections.IncludeStatistics) {
            if (periodDays == 1) {
                weeklyStatistics = await statisticsReadService
                    .GetStatisticsAsync(userId, weeklyFrom, dayEnd, 1, cancellationToken, calendar?.TimeZone);
                if (weeklyStatistics.IsSuccess) {
                    statistics = Result.Success<IReadOnlyList<DashboardStatisticsBucketReadModel>>([
                        .. weeklyStatistics.Value.Where(bucket => bucket.DateFrom >= dayStart && bucket.DateFrom <= dayEnd),
                    ]);
                }
            } else {
                statistics = await statisticsReadService
                    .GetStatisticsAsync(userId, dayStart, dayEnd, periodDays, cancellationToken, calendar?.TimeZone);
                if (statistics.IsFailure) {
                    return Result.Failure<DashboardReadModel>(statistics.Error);
                }

                weeklyStatistics = await statisticsReadService
                    .GetStatisticsAsync(userId, weeklyFrom, dayEnd, 1, cancellationToken, calendar?.TimeZone);
            }
        }

        if (weeklyStatistics.IsFailure) {
            return Result.Failure<DashboardReadModel>(weeklyStatistics.Error);
        }

        DashboardComparisonModel? comparison = null;
        if (calendar?.ComparisonStartUtc is { } previousStart) {
            IReadOnlyList<DashboardStatisticsBucketReadModel> previousDays = [];
            if (sections.IncludeStatistics) {
                if (periodDays == 1) {
                    // The one-day chart already includes yesterday in the client's time zone.
                    previousDays = [.. weeklyStatistics.Value.Where(day => day.DateFrom >= previousStart && day.DateFrom < dayStart)];
                } else {
                    Result<IReadOnlyList<DashboardStatisticsBucketReadModel>> previous = await statisticsReadService.GetStatisticsAsync(
                        userId, previousStart, dayStart.AddTicks(-1), 1, cancellationToken, calendar.TimeZone);
                    if (previous.IsFailure) {
                        return Result.Failure<DashboardReadModel>(previous.Error);
                    }
                    previousDays = previous.Value;
                }
            }

            DateOnly previousFrom = LocalCalendar.DateAt(previousStart, calendar.TimeZone);
            var currentMetrics = new DashboardPeriodMetricsModel(Weight: null, Waist: null, Hydration: null, Fasting: null);
            DashboardPeriodMetricsModel previousMetrics = currentMetrics;
            if (sections.IncludeWeight || sections.IncludeWaist || sections.IncludeHydration || sections.IncludeFasting) {
                (currentMetrics, previousMetrics) = await metricsReadService.GetAsync(
                    userId, previousFrom.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc), calendar.Date, calendar.DateTo, calendar.TimeZone,
                    sections.IncludeWeight, sections.IncludeWaist, sections.IncludeHydration, sections.IncludeFasting, cancellationToken);
            }
            comparison = DashboardStatisticsMapper.ToComparison(
                previousFrom, DateOnly.FromDateTime(calendar.Date).AddDays(-1), previousDays, calendar.TimeZone, currentMetrics, previousMetrics);
        }

        Result<DashboardMealsReadModel> meals = sections.IncludeMeals
            ? await mealsReadService.GetMealsAsync(userId, page, pageSize, dayStart, dayEnd, cancellationToken)
            : Result.Success(new DashboardMealsReadModel([], page, pageSize, 0, 0));
        if (meals.IsFailure) {
            return Result.Failure<DashboardReadModel>(meals.Error);
        }

        DashboardBodyReadModel body = await bodyReadService.GetBodyAsync(
            userId,
            dayStart,
            dayEnd,
            trendStart,
            trendQuantizationDays: 1,
            sections.IncludeWeight,
            sections.IncludeWaist,
            sections.IncludeHydration,
            cancellationToken, calendar);

        return Result.Success(new DashboardReadModel(statistics.Value, weeklyStatistics.Value, body, meals.Value, comparison));
    }
}
