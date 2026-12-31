using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Dashboard.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;

namespace FoodDiary.Modules.Dashboard.Application.Services;

internal static class DashboardStatisticsMapper {
    public static DashboardStatisticsModel ToModel(DashboardStatisticsBucketReadModel? response, DashboardUserContextModel? user) {
        if (response is null) {
            return CreateEmpty();
        }

        return new DashboardStatisticsModel(
            response.TotalCalories,
            response.AverageProteins,
            response.AverageFats,
            response.AverageCarbs,
            response.AverageFiber,
            user?.ProteinTarget,
            user?.FatTarget,
            user?.CarbTarget,
            user?.FiberTarget);
    }

    public static IReadOnlyList<DailyCaloriesModel> ToWeeklyCalories(
        IReadOnlyList<DashboardStatisticsBucketReadModel> responses,
        DashboardUserContextModel user,
        TimeZoneInfo timeZone) {
        return responses
            .OrderBy(response => response.DateFrom)
            .Select(response => {
                DateOnly day = LocalCalendar.DateAt(response.DateFrom, timeZone);
                UserDailyGoals goals = user.GetGoalsForDate(day);
                return new DailyCaloriesModel(
                    response.DateFrom,
                    response.TotalCalories,
                    response.TotalProteins,
                    response.TotalFats,
                    response.TotalCarbs,
                    response.TotalFiber,
                    goals.CalorieSchedule.GetReportTargetForDate(day),
                    goals.ProteinTarget,
                    goals.FatTarget,
                    goals.CarbTarget,
                    goals.FiberTarget,
                    HasMeals(response),
                    day,
                    response.HasIncompleteCaloriesOrMacros);
            })
            .ToList();
    }

    public static DashboardComparisonModel ToComparison(
        DateOnly previousFrom,
        DateOnly previousTo,
        IReadOnlyList<DashboardStatisticsBucketReadModel> days,
        TimeZoneInfo timeZone,
        DashboardPeriodMetricsModel currentMetrics,
        DashboardPeriodMetricsModel previousMetrics) {
        // A recorded zero contributes to the denominator. Empty calendar buckets do not.
        DashboardStatisticsBucketReadModel[] recorded = [.. days.Where(HasMeals)];
        return new DashboardComparisonModel(
            previousFrom,
            previousTo,
            [.. days.OrderBy(day => day.DateFrom).Select(day =>
                new DashboardComparisonDayModel(
                    LocalCalendar.DateAt(day.DateFrom, timeZone), day.TotalCalories, HasMeals(day), day.HasIncompleteCaloriesOrMacros))],
            recorded.Length > 0 ? recorded.Average(day => day.TotalProteins) : null,
            recorded.Length > 0 ? recorded.Average(day => day.TotalFats) : null,
            recorded.Length > 0 ? recorded.Average(day => day.TotalCarbs) : null,
            recorded.Length > 0 ? recorded.Average(day => day.TotalFiber) : null,
            currentMetrics,
            previousMetrics);
    }

    private static bool HasMeals(DashboardStatisticsBucketReadModel day) => day.MealCount > 0 || day.TrackedDayCount > 0;

    private static DashboardStatisticsModel CreateEmpty() =>
        new(0, 0, 0, 0, 0, ProteinGoal: null, FatGoal: null, CarbGoal: null, FiberGoal: null);
}
