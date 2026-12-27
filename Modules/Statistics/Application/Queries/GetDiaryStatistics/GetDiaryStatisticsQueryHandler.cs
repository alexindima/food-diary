using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationByDay;
using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadMealNutritionByDay;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Statistics.Application.Common;
using FoodDiary.Modules.Statistics.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Statistics.Application.Queries.GetDiaryStatistics;

public sealed class GetDiaryStatisticsQueryHandler(
    IUserCalendarProfileReadService calendars, IUserDiaryGoalsReadService goals,
    ISender sender, TimeProvider timeProvider, IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetDiaryStatisticsQuery, Result<DiaryStatisticsSummaryModel>> {
    private static readonly ReadSnapshotBudget Budget = new(TimeSpan.FromSeconds(15), MaximumQueries: 32);

    public Task<Result<DiaryStatisticsSummaryModel>> Handle(GetDiaryStatisticsQuery query, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(Budget, token => HandleAsync(query, TimeZoneInfo.FindSystemTimeZoneById, token), cancellationToken);

    internal async Task<Result<DiaryStatisticsSummaryModel>> HandleAsync(GetDiaryStatisticsQuery query,
        Func<string, TimeZoneInfo> resolveTimeZone, CancellationToken cancellationToken) {
        Result<UserCalendarProfileModel> profileResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId, calendars.GetCalendarProfileAsync, static profile => profile.Id, cancellationToken,
            new Error("Statistics.ProfileNotFound", "Profile was not found.", ErrorKind.NotFound));
        if (profileResult.IsFailure) {
            return Result.Failure<DiaryStatisticsSummaryModel>(profileResult.Error);
        }
        if (query.Days is not (1 or 7)) {
            return Result.Failure<DiaryStatisticsSummaryModel>(new Error("Statistics.InvalidDays", "Choose one or seven calendar days.", ErrorKind.Validation));
        }
        UserCalendarProfileModel profile = profileResult.Value;
        var owner = new UserId(profile.Id);
        string zone = profile.TimeZoneId ?? "UTC";
        IReadOnlyList<LocalStatisticsDay> days;
        try {
            days = LocalStatisticsCalendar.GetDays(timeProvider.GetUtcNow().UtcDateTime, zone, query.Days, resolveTimeZone);
        } catch (TimeZoneNotFoundException) {
            return InvalidTimeZone();
        } catch (InvalidTimeZoneException) {
            return InvalidTimeZone();
        }
        Result<UserDiaryGoalsModel> datedGoals = await goals.GetDiaryGoalsAsync(
            owner, days[0].Date, days[^1].Date, cancellationToken);
        if (datedGoals.IsFailure) {
            return Result.Failure<DiaryStatisticsSummaryModel>(datedGoals.Error);
        }
        var intervals = new LocalDayIntervals(days[0].Date, [.. days.Select(day => day.StartUtc), days[^1].EndExclusiveUtc]);
        Result<IReadOnlyDictionary<DateOnly, MealDayNutrition>> nutrition = await sender.Send(
            new ReadMealNutritionByDayQuery(owner, intervals), cancellationToken);
        if (nutrition.IsFailure) {
            return Result.Failure<DiaryStatisticsSummaryModel>(nutrition.Error);
        }
        IReadOnlyDictionary<DateOnly, long> water = await sender.Send(
            new ReadHydrationByDayQuery(owner, intervals), cancellationToken);

        List<DiaryStatisticsDayModel> summaries = [with(capacity: days.Count)];
        foreach (LocalStatisticsDay day in days) {
            MealDayNutrition totals = nutrition.Value.GetValueOrDefault(day.Date);
            summaries.Add(new DiaryStatisticsDayModel(day.Date, totals.TotalCalories, totals.TotalProteins,
                totals.TotalFats, totals.TotalCarbs, totals.TotalFiber, water.GetValueOrDefault(day.Date),
                totals.MealCount, datedGoals.Value.CalorieTargets[day.Date]));
        }
        return Result.Success(new DiaryStatisticsSummaryModel(zone, summaries, datedGoals.Value.EffectiveWaterGoal));
    }

    private static Result<DiaryStatisticsSummaryModel> InvalidTimeZone() => Result.Failure<DiaryStatisticsSummaryModel>(
        new Error("Statistics.InvalidTimeZone", "Update the time zone in your profile.", ErrorKind.Validation));
}
