namespace FoodDiary.Modules.Dashboard.Presentation.Contracts.Responses;

public sealed record DashboardComparisonHttpResponse(
    DateOnly PreviousFrom,
    DateOnly PreviousTo,
    IReadOnlyList<DashboardComparisonDayHttpResponse> Days,
    double? AverageProteins,
    double? AverageFats,
    double? AverageCarbs,
    double? AverageFiber,
    DashboardPeriodMetricsHttpResponse CurrentMetrics,
    DashboardPeriodMetricsHttpResponse PreviousMetrics);
