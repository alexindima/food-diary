namespace FoodDiary.Modules.Dashboard.Presentation.Contracts.Responses;

public sealed record DashboardPeriodMetricsHttpResponse(
    DashboardPeriodMetricHttpResponse? Weight,
    DashboardPeriodMetricHttpResponse? Waist,
    DashboardPeriodMetricHttpResponse? Hydration,
    DashboardPeriodMetricHttpResponse? Fasting);
