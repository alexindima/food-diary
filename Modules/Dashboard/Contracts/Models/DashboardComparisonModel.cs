namespace FoodDiary.Modules.Dashboard.Contracts.Models;

public sealed record DashboardComparisonModel(
    DateOnly PreviousFrom,
    DateOnly PreviousTo,
    IReadOnlyList<DashboardComparisonDayModel> Days,
    double? AverageProteins,
    double? AverageFats,
    double? AverageCarbs,
    double? AverageFiber,
    DashboardPeriodMetricsModel CurrentMetrics,
    DashboardPeriodMetricsModel PreviousMetrics);
