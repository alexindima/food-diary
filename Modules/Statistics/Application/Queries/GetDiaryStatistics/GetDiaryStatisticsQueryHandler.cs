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

public sealed class GetDiaryStatisticsQueryHandler(ICurrentUserAccessService accessService, IUserDashboardProfileReadService profiles,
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
        Result<UserDashboardProfileModel> profileResult = await profiles.GetDashboardProfileAsync(owner.Value, cancellationToken);
        if (profileResult.IsFailure) {
            return Result.Failure<DiaryStatisticsSummaryModel>(profileResult.Error);
        }
        UserDashboardProfileModel profile = profileResult.Value;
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
        Result<UserDashboardProfileModel> datedProfile = await profiles.GetDashboardProfileAsync(owner.Value, cancellationToken,
            days.Min(day => day.Date), days.Max(day => day.Date));
        if (datedProfile.IsFailure) {
            return Result.Failure<DiaryStatisticsSummaryModel>(datedProfile.Error);
        }
        profile = datedProfile.Value;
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
                waterMl, buckets.Sum(bucket => bucket.MealCount), profile.GetCalorieTargetForDate(day.Date)));
        }
        return Result.Success(new DiaryStatisticsSummaryModel(zone, summaries, profile.HydrationGoal ?? profile.WaterGoal));
    }

    private static Result<DiaryStatisticsSummaryModel> InvalidTimeZone() => Result.Failure<DiaryStatisticsSummaryModel>(
        new Error("Statistics.InvalidTimeZone", "Update the time zone in your profile.", ErrorKind.Validation));
}
