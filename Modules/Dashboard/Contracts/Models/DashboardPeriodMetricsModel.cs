namespace FoodDiary.Modules.Dashboard.Contracts.Models;

public sealed record DashboardPeriodMetricsModel(
    DashboardPeriodMetricModel? Weight,
    DashboardPeriodMetricModel? Waist,
    DashboardPeriodMetricModel? Hydration,
    DashboardPeriodMetricModel? Fasting);
