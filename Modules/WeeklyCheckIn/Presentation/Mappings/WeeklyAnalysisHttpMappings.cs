using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.DeleteWeeklyAnalysis;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.MarkWeeklyAnalysisViewed;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalysis;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalyses;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Requests;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Mappings;

public static class WeeklyAnalysisHttpMappings {
    public static GetWeeklyAnalysesQuery ToQuery(this GetWeeklyAnalysesHttpQuery query, Guid userId) =>
        new(userId, query.WeekStart, query.Before);

    public static GetWeeklyAnalysisQuery ToReportQuery(Guid userId, Guid reportId) => new(userId, reportId);

    public static MarkWeeklyAnalysisViewedCommand ToMarkViewedCommand(Guid userId, Guid reportId) => new(userId, reportId);

    public static DeleteWeeklyAnalysisCommand ToDeleteCommand(Guid userId, Guid reportId) => new(userId, reportId);

    public static WeeklyAnalysisHistoryHttpResponse ToHttpResponse(this AnalysisHistory page) =>
        new(page.Selected?.ToHttpResponse(), page.Trial?.ToHttpResponse(), page.TrialLoggedDays,
            [.. page.Weeks.Select(ToHttpResponse)], page.NextBefore) {
            Availability = page.Availability,
            ExpectingReport = page.ExpectingReport,
        };

    public static WeeklyAnalysisReportHttpResponse ToHttpResponse(this AnalysisReport report) =>
        new(report.Period.ToHttpResponse(), report.LoggedDays, report.ComparableDays, report.Limited,
            report.DiaryChanged, report.Summary, [.. report.Strengths.Select(ToHttpResponse)],
            [.. report.Observations.Select(ToHttpResponse)], [.. report.Recommendations.Select(ToHttpResponse)],
            report.Focus?.ToHttpResponse(), [.. report.Comparisons.Select(item =>
                new WeeklyAnalysisComparisonHttpResponse(item.Metric, item.Recorded, item.Goal, item.Days))]) {
            Quality = report.Quality is { } quality
                ? new WeeklyAnalysisQualityHttpResponse([.. quality.Ideas.Select(ToHttpResponse)],
                    [.. quality.Nutrients.Select(n => new WeeklyAnalysisNutrientHttpResponse(n.Metric, n.Average, n.Reference, n.Days))])
                : null,
            BodyTrend = report.BodyTrend is { } trend
                ? new WeeklyAnalysisBodyTrendHttpResponse(trend.LocalStart, trend.LocalEnd,
                    trend.Weight?.ToHttpResponse(), trend.Waist?.ToHttpResponse())
                : null,
        };

    private static WeeklyAnalysisBodyMetricHttpResponse ToHttpResponse(this AnalysisBodyMetric value) =>
        new(value.LatestValue, value.LatestDate, value.Samples, value.FirstWeekStart, value.LastWeekStart,
            value.FirstWeekAverage, value.LastWeekAverage, value.FirstWeekSamples, value.LastWeekSamples, value.Change, value.Target);

    private static WeeklyAnalysisSummaryHttpResponse ToHttpResponse(this AnalysisSummary value) =>
        new(value.Id, value.Trial, value.Status, value.LocalStart, value.LocalEnd,
            value.StartUtc, value.EndUtc, value.TimeZoneId, value.Viewed) {
            LoggedDays = value.LoggedDays,
            ComparableDays = value.ComparableDays,
            FailureReason = value.FailureReason,
        };

    private static WeeklyAnalysisAdviceHttpResponse ToHttpResponse(this AnalysisAdvice value) =>
        new(value.Title, value.Description, value.SuggestedFoods, value.TargetDays);
}
