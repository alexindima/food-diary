using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Exercises.Contracts.Queries.ReadExerciseCalories;
using FoodDiary.Modules.Exercises.Contracts.Queries.ReadExerciseCalorieTotals;
using FoodDiary.Modules.Exercises.Contracts.Models;
using FoodDiary.Modules.Fasting.Contracts.Queries.ReadCurrentFasting;
using FoodDiary.Modules.Fasting.Contracts.Queries.ReadRecentCompletedFasts;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Results;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Common;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Models;
using FoodDiary.Modules.Dashboard.Application.Internal;
using FoodDiary.Modules.Cycles.Contracts.Models;
using FoodDiary.Modules.Cycles.Contracts.Queries.GetCurrentCycle;
using FoodDiary.Modules.DailyAdvices.Contracts.Models;
using FoodDiary.Modules.DailyAdvices.Contracts.Queries.GetDailyAdvice;
using FoodDiary.Modules.Dashboard.Application.Models;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Tdee.Contracts.Models;
using FoodDiary.Modules.Tdee.Contracts.Queries.GetTdeeInsight;
using FoodDiary.Modules.Dashboard.Application.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Dashboard.Application.Services;

internal sealed class DashboardSectionDataLoader(
    ISender sender,
    IDashboardUserContextService dashboardUserContextService,

    IDashboardReadService dashboardReadService) : IDashboardSectionDataLoader {
    internal const int MaxPeriodDays = TemporalRangePolicy.MaxPeriodDays;
    private const int DefaultPageSize = 10;
    private const int DefaultTrendDays = 7;
    private const int MaxTrendDays = 31;
    private const int MinTimeZoneOffsetMinutes = -840;
    private const int MaxTimeZoneOffsetMinutes = 840;

    public async Task<Result<DashboardBuildContext>> CreateBuildContextAsync(
        DashboardSnapshotRequest request,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = UserIdParser.Parse(
            request.UserId,
            Errors.Validation.Invalid(nameof(request.UserId), "User id must not be empty."));
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<DashboardBuildContext>(userIdResult);
        }

        if (request.TimeZoneOffsetMinutes is < MinTimeZoneOffsetMinutes or > MaxTimeZoneOffsetMinutes) {
            return Result.Failure<DashboardBuildContext>(
                Errors.Validation.Invalid(
                    nameof(request.TimeZoneOffsetMinutes),
                    "Time-zone offset must be between -840 and 840 minutes."));
        }

        if (request.UseUserTimeZone) {
            (DateOnly goalsFrom, DateOnly goalsTo) = GetGoalRange(request);
            if (goalsTo < goalsFrom || goalsTo.DayNumber - goalsFrom.DayNumber > MaxPeriodDays) {
                return Result.Failure<DashboardBuildContext>(Errors.Validation.Invalid(nameof(request.DateTo), "Calendar dates are outside the supported range."));
            }
            Result<DashboardUserContextModel> userResult = await dashboardUserContextService
                .GetAccessibleDashboardUserAsync(userIdResult.Value, cancellationToken, goalsFrom, goalsTo);
            if (userResult.IsFailure) {
                return Result.Failure<DashboardBuildContext>(userResult.Error);
            }
            request = request with { UserContext = userResult.Value, TimeZoneId = userResult.Value.TimeZoneId, TimeZoneOffsetMinutes = null };
        }

        if (!LocalCalendar.TryResolve(request.TimeZoneId, request.TimeZoneOffsetMinutes, out TimeZoneInfo timeZone)) {
            return Result.Failure<DashboardBuildContext>(Errors.Validation.Invalid(nameof(request.TimeZoneId), "Unknown time zone."));
        }
        return await CreateBuildContextAsync(request, userIdResult.Value, timeZone, cancellationToken);
    }

    internal async Task<Result<DashboardBuildContext>> CreateBuildContextAsync(
        DashboardSnapshotRequest request,
        UserId userId,
        TimeZoneInfo timeZone,
        CancellationToken cancellationToken) {
        DateTime normalizedDate = UtcDateNormalizer.NormalizeDatePreservingUnspecifiedAsUtc(request.Date);
        DateTime normalizedDateTo = UtcDateNormalizer.NormalizeDatePreservingUnspecifiedAsUtc(request.DateTo ?? request.Date);
        if (!TemporalRangePolicy.IsPeriodWithinLimit(normalizedDate, normalizedDateTo)) {
            return Result.Failure<DashboardBuildContext>(Errors.Validation.Invalid(nameof(request.DateTo), $"Calendar dates must be ordered and span at most {MaxPeriodDays} days."));
        }
        int periodDays = TemporalRangePolicy.GetInclusiveDayCount(normalizedDate, normalizedDateTo);
        int trendDays = Math.Clamp(request.TrendDays <= 0 ? DefaultTrendDays : request.TrendDays, 1, MaxTrendDays);
        DateTime dayStart;
        DateTime dayEndStart;
        DateTime dayEndExclusive;
        DateTime trendStart;
        DashboardCalendarRange calendar;
        try {
            var date = DateOnly.FromDateTime(normalizedDate);
            var dateTo = DateOnly.FromDateTime(normalizedDateTo);
            DateOnly trendDate = date.AddDays(-(trendDays - 1));
            dayStart = LocalCalendar.StartOfDayUtc(date, timeZone);
            dayEndStart = LocalCalendar.StartOfDayUtc(dateTo, timeZone);
            dayEndExclusive = LocalCalendar.StartOfDayUtc(dateTo.AddDays(1), timeZone);
            trendStart = LocalCalendar.StartOfDayUtc(trendDate, timeZone);
            if (LocalCalendar.DateAt(dayStart, timeZone) != date || dayEndExclusive <= dayEndStart) {
                return Result.Failure<DashboardBuildContext>(Errors.Validation.Invalid(nameof(request.Date), "Calendar day does not exist in this time zone."));
            }
            DateTime? comparisonStart = null;
            if (request.ForDietologist && request.Sections is { ComparePrevious: true }) {
                DateOnly previousFrom = date.AddDays(-periodDays);
                comparisonStart = LocalCalendar.StartOfDayUtc(previousFrom, timeZone);
                if (LocalCalendar.DateAt(comparisonStart.Value, timeZone) != previousFrom) {
                    return Result.Failure<DashboardBuildContext>(Errors.Validation.Invalid(nameof(request.Date), "Comparison day does not exist in this time zone."));
                }
            }
            calendar = new DashboardCalendarRange(normalizedDate, normalizedDateTo, trendDate.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc), timeZone) {
                ComparisonStartUtc = comparisonStart,
                AnalysisDateFrom = (request.Sections ?? DashboardSnapshotSections.All).IncludeTdee &&
                    TemporalRangePolicy.TryAddDays(normalizedDate, -TdeeMeasurementSnapshot.AnalysisPeriodDays, out DateTime start)
                    ? start : null,
            };
        } catch (ArgumentOutOfRangeException) {
            return Result.Failure<DashboardBuildContext>(Errors.Validation.Invalid(nameof(request.Date), "Date range is outside supported boundaries."));
        }

        DashboardUserContextModel currentUser;
        if (request.UserContext is not null) {
            if (request.UserContext.Id != userId.Value) {
                return Result.Failure<DashboardBuildContext>(
                    Errors.Validation.Invalid(nameof(request.UserContext), "Dashboard user context must match the requested user."));
            }

            currentUser = request.UserContext;
        } else {
            (DateOnly goalsFrom, DateOnly goalsTo) = GetGoalRange(request);
            Result<DashboardUserContextModel> userResult = await dashboardUserContextService
                .GetAccessibleDashboardUserAsync(userId, cancellationToken, goalsFrom, goalsTo);
            if (userResult.IsFailure) {
                return Result.Failure<DashboardBuildContext>(userResult.Error);
            }

            currentUser = userResult.Value;
        }

        return Result.Success(new DashboardBuildContext(
            userId,
            dayStart,
            dayEndStart,
            dayEndExclusive.AddTicks(-1),
            periodDays,
            string.IsNullOrWhiteSpace(request.Locale) ? "en" : request.Locale,
            PaginationPolicy.NormalizePage(request.Page),
            PaginationPolicy.NormalizePageSize(request.PageSize, DefaultPageSize),
            trendDays,
            trendStart,
            request.Sections ?? DashboardSnapshotSections.All,
            currentUser,
            calendar));
    }

    private static (DateOnly From, DateOnly To) GetGoalRange(DashboardSnapshotRequest request) {
        var from = DateOnly.FromDateTime(UtcDateNormalizer.NormalizeDatePreservingUnspecifiedAsUtc(request.Date));
        var to = DateOnly.FromDateTime(UtcDateNormalizer.NormalizeDatePreservingUnspecifiedAsUtc(request.DateTo ?? request.Date));
        if (from == to) {
            from = DateOnly.FromDayNumber(Math.Max(0, from.DayNumber - 6));
        }
        return (from, to);
    }

    public Task<Result<DashboardReadModel>> LoadDashboardDataAsync(
        DashboardBuildContext context,
        CancellationToken cancellationToken) =>
        dashboardReadService.GetSnapshotDataAsync(
            context.UserId,
            context.DayStart,
            context.DayEnd,
            context.TrendStart,
            context.PeriodDays,
            context.Page,
            context.PageSize,
            new DashboardReadSections(
                context.Sections.IncludeStatistics,
                context.Sections.IncludeMeals,
                context.Sections.IncludeWeight,
                context.Sections.IncludeWaist,
                context.Sections.IncludeHydration,
                context.Sections.IncludeFasting),
            cancellationToken,
            context.Calendar);

    public async Task<Result<DailyAdviceModel>?> LoadAdviceAsync(
        DashboardBuildContext context,
        CancellationToken cancellationToken) {
        return context.Sections.IncludeAdvice
            ? await sender.Send(new GetDailyAdviceQuery(context.UserId, context.Calendar.Date, context.Locale), cancellationToken)
            : null;
    }

    public Task<FastingSessionModel?> LoadFastingAsync(
        DashboardBuildContext context,
        CancellationToken cancellationToken) =>
        context.Sections.IncludeFasting
            ? sender.Send(new ReadCurrentFastingQuery(context.UserId), cancellationToken)
            : Task.FromResult<FastingSessionModel?>(null);

    public Task<IReadOnlyList<CompletedFastModel>> LoadRecentCompletedFastsAsync(
        DashboardBuildContext context,
        CancellationToken cancellationToken) =>
        sender.Send(new ReadRecentCompletedFastsQuery(context.UserId, context.DayStart, context.DayEnd), cancellationToken);

    public async Task<ExerciseCalorieTotals> LoadCaloriesBurnedAsync(
        DashboardBuildContext context,
        CancellationToken cancellationToken) {
        if (!context.Sections.IncludeExercise) {
            return default;
        }
        if (context.Calendar.AnalysisDateFrom is { } start) {
            return await sender.Send(new ReadExerciseCalorieTotalsQuery(context.UserId, start, context.Calendar.Date), cancellationToken);
        }
        double day = await sender.Send(new ReadExerciseCaloriesQuery(context.UserId, context.Calendar.Date), cancellationToken);
        return new ExerciseCalorieTotals(day, day);
    }

    public async Task<Result<TdeeInsightModel>?> LoadTdeeAsync(
        DashboardSnapshotRequest request,
        DashboardBuildContext context,
        DashboardBodyReadModel body,
        ExerciseCalorieTotals exercise,
        CancellationToken cancellationToken) {
        if (!context.Sections.IncludeTdee) {
            return null;
        }

        var day = DateOnly.FromDateTime(context.Calendar.Date);
        var query = new GetTdeeInsightQuery(request.UserId, day, request.TimeZoneId, request.TimeZoneOffsetMinutes) {
            Measurements = new TdeeMeasurementSnapshot(context.UserId.Value, day,
                context.Sections.IncludeWeight && body.AnalysisWeights is { } weights
                    ? [.. weights.Select(point => new TdeeWeightSample(point.Date, point.WeightKg))] : null,
                context.Sections.IncludeExercise ? exercise.Period : null),
        };
        return await sender.Send(query, cancellationToken);
    }

    public async Task<Result<CycleModel?>?> LoadCycleAsync(
        DashboardSnapshotRequest request,
        DashboardBuildContext context,
        CancellationToken cancellationToken) {
        if (!context.Sections.IncludeCycle) {
            return null;
        }

        return await sender
            .Send(new GetCurrentCycleQuery(request.UserId, DateOnly.FromDateTime(context.Calendar.Date)), cancellationToken);
    }

}
