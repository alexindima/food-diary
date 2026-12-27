using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationInterval;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadMealNutritionStatistics;
using FoodDiary.Mediator;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Queries.ReadWaistEntries;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Queries.ReadWeightEntries;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyCheckIn;

public sealed class GetWeeklyCheckInQueryHandler(
    ISender sender,
    ICurrentUserAccessService currentUserAccessService,
    IUserWeeklyCheckInProfileReadService userProfileReadService,
    TimeProvider dateTimeProvider,
    IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetWeeklyCheckInQuery, Result<WeeklyCheckInModel>> {
    private static readonly DateOnly EarliestSupportedWeekStart = DateOnly.MinValue.AddDays(7);

    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 24);

    public Task<Result<WeeklyCheckInModel>> Handle(GetWeeklyCheckInQuery query, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(SnapshotBudget, token => ReadSnapshotAsync(query, token), cancellationToken);

    private async Task<Result<WeeklyCheckInModel>> ReadSnapshotAsync(
        GetWeeklyCheckInQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<WeeklyCheckInModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        if (!LocalCalendar.TryResolve(query.TimeZoneId, offsetMinutes: null, out TimeZoneInfo timeZone)) {
            return Result.Failure<WeeklyCheckInModel>(Errors.Validation.Invalid(nameof(query.TimeZoneId), "Provide a valid calendar time zone."));
        }
        var today = LocalCalendar.DateAt(dateTimeProvider.GetUtcNow().UtcDateTime, timeZone).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        DateTime currentWeekStart = StartOfWeek(today);
        if (query.WeekStart is { } requestedWeek && requestedWeek < EarliestSupportedWeekStart) {
            return Result.Failure<WeeklyCheckInModel>(Errors.Validation.Invalid(
                nameof(query.WeekStart),
                "The previous week is outside the supported date range."));
        }

        DateTime thisWeekStart = query.WeekStart is { } requestedWeekStart
            ? DateTime.SpecifyKind(requestedWeekStart.ToDateTime(TimeOnly.MinValue), DateTimeKind.Utc)
            : currentWeekStart;
        if (thisWeekStart.DayOfWeek != DayOfWeek.Monday) {
            return Result.Failure<WeeklyCheckInModel>(Errors.Validation.Invalid(
                nameof(query.WeekStart),
                "Week start must be a Monday."));
        }

        if (thisWeekStart > currentWeekStart) {
            return Result.Failure<WeeklyCheckInModel>(Errors.Validation.Invalid(
                nameof(query.WeekStart),
                "Future weeks are not available."));
        }

        DateTime thisWeekEnd = thisWeekStart == currentWeekStart ? today : thisWeekStart.AddDays(6);
        DateTime lastWeekStart = thisWeekStart.AddDays(-7);
        DateTime lastWeekEnd = thisWeekStart.AddDays(-1);
        try {
            _ = LocalCalendar.StartOfDayUtc(DateOnly.FromDateTime(lastWeekStart), timeZone);
        } catch (ArgumentOutOfRangeException) {
            return Result.Failure<WeeklyCheckInModel>(Errors.Validation.Invalid(
                nameof(query.WeekStart),
                "The previous week is outside the supported date range."));
        }

        Result<UserWeeklyCheckInProfileModel> profileResult = await userProfileReadService.GetWeeklyCheckInProfileAsync(userId, cancellationToken,
            DateOnly.FromDateTime(thisWeekStart), DateOnly.FromDateTime(thisWeekEnd));
        if (profileResult.IsFailure) {
            return Result.Failure<WeeklyCheckInModel>(profileResult.Error);
        }
        UserWeeklyCheckInProfileModel profile = profileResult.Value;
        Result<WeekSummaryModel> thisWeekSummaryResult = await LoadWeekSummaryAsync(userId, thisWeekStart, thisWeekEnd, timeZone, query.TimeZoneId, cancellationToken);
        if (thisWeekSummaryResult.IsFailure) {
            return Result.Failure<WeeklyCheckInModel>(thisWeekSummaryResult.Error);
        }

        Result<WeekSummaryModel> lastWeekSummaryResult = await LoadWeekSummaryAsync(userId, lastWeekStart, lastWeekEnd, timeZone, query.TimeZoneId, cancellationToken);
        if (lastWeekSummaryResult.IsFailure) {
            return Result.Failure<WeeklyCheckInModel>(lastWeekSummaryResult.Error);
        }

        WeekSummaryModel thisWeekSummary = thisWeekSummaryResult.Value;
        WeekSummaryModel lastWeekSummary = lastWeekSummaryResult.Value;
        WeekTrendModel trends = WeeklyCheckInCalculator.BuildTrends(thisWeekSummary, lastWeekSummary);
        IReadOnlyList<string> suggestions = WeeklyCheckInCalculator.GenerateSuggestions(thisWeekSummary, trends,
            profile.GetAverageCalorieTarget(DateOnly.FromDateTime(thisWeekStart), DateOnly.FromDateTime(thisWeekEnd)));

        return Result.Success(new WeeklyCheckInModel(thisWeekSummary, lastWeekSummary, trends, suggestions));
    }

    private static DateTime StartOfWeek(DateTime date) {
        int daysSinceMonday = ((int)date.DayOfWeek - (int)DayOfWeek.Monday + 7) % 7;
        return date.AddDays(-daysSinceMonday);
    }
    private async Task<Result<WeekSummaryModel>> LoadWeekSummaryAsync(
        UserId userId,
        DateTime dateFrom,
        DateTime dateTo,
        TimeZoneInfo timeZone,
        string? timeZoneId,
        CancellationToken cancellationToken) {
        DateTime mealFrom = LocalCalendar.StartOfDayUtc(DateOnly.FromDateTime(dateFrom), timeZone);
        DateTime endExclusive = LocalCalendar.StartOfDayUtc(DateOnly.FromDateTime(dateTo).AddDays(1), timeZone);
        DateTime mealTo = endExclusive.AddTicks(-10);
        Result<IReadOnlyList<MealNutritionStatisticsBucket>> nutritionResult = await sender.Send(new ReadMealNutritionStatisticsQuery(
            userId,
            mealFrom,
            mealTo,
            QuantizationDays: 1, TimeZoneId: timeZoneId),
            cancellationToken);
        if (nutritionResult.IsFailure) {
            return Result.Failure<WeekSummaryModel>(nutritionResult.Error);
        }

        IReadOnlyList<WeightEntryModel> weights = await sender.Send(new ReadWeightEntriesQuery(UserId: userId, DateFrom: dateFrom, DateTo: dateTo, Limit: null, Descending: false), cancellationToken);
        IReadOnlyList<WaistEntryModel> waists = await sender.Send(new ReadWaistEntriesQuery(UserId: userId, DateFrom: dateFrom, DateTo: dateTo, Limit: null, Descending: false), cancellationToken);
        long hydration = await sender.Send(new ReadHydrationIntervalQuery(userId, mealFrom, endExclusive), cancellationToken);

        return Result.Success(WeeklyCheckInCalculator.BuildSummary(
            nutritionResult.Value,
            nutritionResult.Value.Sum(static bucket => bucket.MealCount),
            weights,
            waists,
            checked((int)hydration),
            daysInPeriod: (dateTo.Date - dateFrom.Date).Days + 1));
    }
}
