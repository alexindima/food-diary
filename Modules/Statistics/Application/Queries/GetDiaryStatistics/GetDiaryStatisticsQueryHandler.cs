using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationInterval;
using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadMealNutritionStatistics;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Statistics.Application.Common;
using FoodDiary.Modules.Statistics.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Statistics.Application.Queries.GetDiaryStatistics;

public sealed class GetDiaryStatisticsQueryHandler(ICurrentUserAccessService accessService,
    IUserCalendarProfileReadService calendars, IUserDiaryGoalsReadService goals,
    ISender sender, TimeProvider timeProvider, IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetDiaryStatisticsQuery, Result<DiaryStatisticsSummaryModel>> {
    private static readonly ReadSnapshotBudget Budget = new(TimeSpan.FromSeconds(15), MaximumQueries: 32);

    public Task<Result<DiaryStatisticsSummaryModel>> Handle(GetDiaryStatisticsQuery query, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(Budget, token => HandleAsync(query, TimeZoneInfo.FindSystemTimeZoneById, token), cancellationToken);

    internal async Task<Result<DiaryStatisticsSummaryModel>> HandleAsync(GetDiaryStatisticsQuery query,
        Func<string, TimeZoneInfo> resolveTimeZone, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(query.UserId, accessService, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<DiaryStatisticsSummaryModel>(owner.Error);
        }
        if (query.Days is not (1 or 7)) {
            return Result.Failure<DiaryStatisticsSummaryModel>(new Error("Statistics.InvalidDays", "Choose one or seven calendar days.", ErrorKind.Validation));
        }
        Result<UserCalendarProfileModel> profileResult = await calendars.GetCalendarProfileAsync(owner.Value, cancellationToken);
        if (profileResult.IsFailure) {
            return Result.Failure<DiaryStatisticsSummaryModel>(profileResult.Error);
        }
        UserCalendarProfileModel profile = profileResult.Value;
        if (profile.Id != owner.Value.Value) {
            return Result.Failure<DiaryStatisticsSummaryModel>(new Error("Statistics.ProfileNotFound", "Profile was not found.", ErrorKind.NotFound));
        }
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
            owner.Value, days[0].Date, days[^1].Date, cancellationToken);
        if (datedGoals.IsFailure) {
            return Result.Failure<DiaryStatisticsSummaryModel>(datedGoals.Error);
        }
        List<DiaryStatisticsDayModel> summaries = [with(capacity: days.Count)];
        foreach (LocalStatisticsDay day in days) {
            IReadOnlyList<MealNutritionStatisticsBucket> buckets = [];
            long waterMl = 0;
            if (day.StartUtc < day.EndExclusiveUtc) {
                // Two-day quantization keeps even a 25-hour local day in one existing owner bucket.
                Result<IReadOnlyList<MealNutritionStatisticsBucket>> result = await sender.Send(new ReadMealNutritionStatisticsQuery(owner.Value,
                    day.StartUtc, day.EndExclusiveUtc.AddTicks(-10), QuantizationDays: 2), cancellationToken);
                if (result.IsFailure) {
                    return Result.Failure<DiaryStatisticsSummaryModel>(result.Error);
                }
                buckets = result.Value;
                waterMl = await sender.Send(new ReadHydrationIntervalQuery(owner.Value, day.StartUtc, day.EndExclusiveUtc), cancellationToken);
            }
            summaries.Add(new DiaryStatisticsDayModel(day.Date, buckets.Sum(bucket => bucket.TotalCalories), buckets.Sum(bucket => bucket.TotalProteins),
                buckets.Sum(bucket => bucket.TotalFats), buckets.Sum(bucket => bucket.TotalCarbs), buckets.Sum(bucket => bucket.TotalFiber),
                waterMl, buckets.Sum(bucket => bucket.MealCount), datedGoals.Value.CalorieTargets[day.Date]));
        }
        return Result.Success(new DiaryStatisticsSummaryModel(zone, summaries, datedGoals.Value.EffectiveWaterGoal));
    }

    private static Result<DiaryStatisticsSummaryModel> InvalidTimeZone() => Result.Failure<DiaryStatisticsSummaryModel>(
        new Error("Statistics.InvalidTimeZone", "Update the time zone in your profile.", ErrorKind.Validation));
}
