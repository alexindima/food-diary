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
                    response.MealCount > 0 || response.TrackedDayCount > 0,
                    day);
            })
            .ToList();
    }

    private static DashboardStatisticsModel CreateEmpty() =>
        new(0, 0, 0, 0, 0, ProteinGoal: null, FatGoal: null, CarbGoal: null, FiberGoal: null);
}
