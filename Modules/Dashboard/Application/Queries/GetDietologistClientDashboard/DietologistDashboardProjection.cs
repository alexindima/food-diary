using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Dietologist.Contracts.Models;
using FoodDiary.Modules.Hydration.Contracts.Models;

namespace FoodDiary.Modules.Dashboard.Application.Queries.GetDietologistClientDashboard;

internal static class DietologistDashboardProjection {
    // Only explicitly shared fields are copied from the client's own dashboard.
    public static DashboardSnapshotModel Create(DashboardSnapshotModel dashboard, DietologistDashboardAccess access, bool compare) =>
        new(
            Date: dashboard.Date,
            DateTo: dashboard.DateTo,
            DailyGoal: access.NutritionGoals ? dashboard.DailyGoal : 0,
            WeeklyCalorieGoal: access.NutritionGoals ? dashboard.WeeklyCalorieGoal : 0,
            Statistics: new DashboardStatisticsModel(
                TotalCalories: access.Statistics ? dashboard.Statistics.TotalCalories : 0,
                AverageProteins: access.Statistics ? dashboard.Statistics.AverageProteins : 0,
                AverageFats: access.Statistics ? dashboard.Statistics.AverageFats : 0,
                AverageCarbs: access.Statistics ? dashboard.Statistics.AverageCarbs : 0,
                AverageFiber: access.Statistics ? dashboard.Statistics.AverageFiber : 0,
                ProteinGoal: access.NutritionGoals ? dashboard.Statistics.ProteinGoal : null,
                FatGoal: access.NutritionGoals ? dashboard.Statistics.FatGoal : null,
                CarbGoal: access.NutritionGoals ? dashboard.Statistics.CarbGoal : null,
                FiberGoal: access.NutritionGoals ? dashboard.Statistics.FiberGoal : null),
            WeeklyCalories: access.Statistics ? ProjectDays(dashboard.WeeklyCalories, access.NutritionGoals) : [],
            Weight: new DashboardWeightModel(
                Latest: access.Weight ? dashboard.Weight.Latest : null,
                Previous: access.Weight ? dashboard.Weight.Previous : null,
                DesiredWeightKg: access.WeightGoal ? dashboard.Weight.DesiredWeightKg : null),
            Waist: new DashboardWaistModel(
                Latest: access.Waist ? dashboard.Waist.Latest : null,
                Previous: access.Waist ? dashboard.Waist.Previous : null,
                DesiredWaistCm: access.WaistGoal ? dashboard.Waist.DesiredWaistCm : null),
            Meals: access.Meals ? dashboard.Meals : new DashboardMealsModel([], 0),
            Hydration: access.Hydration && dashboard.Hydration is { } hydration
                ? new HydrationDailyModel(hydration.DateUtc, hydration.TotalMl, access.HydrationGoal ? hydration.GoalMl : null)
                : null,
            CurrentFastingSession: access.Fasting ? dashboard.CurrentFastingSession : null,
            WeightTrend: access.Weight ? dashboard.WeightTrend : [],
            WaistTrend: access.Waist ? dashboard.WaistTrend : [],
            HydrationHistory: access.Hydration ? dashboard.HydrationHistory : null,
            RecentCompletedFasts: access.Fasting ? dashboard.RecentCompletedFasts : null,
            Comparison: compare && dashboard.Comparison is { } comparison
                ? new DashboardComparisonModel(
                    comparison.PreviousFrom,
                    comparison.PreviousTo,
                    access.Statistics ? comparison.Days : [],
                    access.Statistics ? comparison.AverageProteins : null,
                    access.Statistics ? comparison.AverageFats : null,
                    access.Statistics ? comparison.AverageCarbs : null,
                    access.Statistics ? comparison.AverageFiber : null,
                    ProjectMetrics(comparison.CurrentMetrics, access),
                    ProjectMetrics(comparison.PreviousMetrics, access))
                : null);

    private static DashboardPeriodMetricsModel ProjectMetrics(DashboardPeriodMetricsModel metrics, DietologistDashboardAccess access) =>
        new(access.Weight ? metrics.Weight : null,
            access.Waist ? metrics.Waist : null,
            access.Hydration ? metrics.Hydration : null,
            access.Fasting ? metrics.Fasting : null);

    private static IReadOnlyList<DailyCaloriesModel> ProjectDays(IReadOnlyList<DailyCaloriesModel> days, bool goals) =>
        [.. days.Select(day => new DailyCaloriesModel(
            day.Date,
            day.Calories,
            day.Proteins,
            day.Fats,
            day.Carbs,
            day.Fiber,
            CalorieGoal: goals ? day.CalorieGoal : null,
            ProteinGoal: goals ? day.ProteinGoal : null,
            FatGoal: goals ? day.FatGoal : null,
            CarbGoal: goals ? day.CarbGoal : null,
            FiberGoal: goals ? day.FiberGoal : null,
            HasMeals: day.HasMeals,
            CalendarDate: day.CalendarDate,
            HasIncompleteCaloriesOrMacros: day.HasIncompleteCaloriesOrMacros))];
}
