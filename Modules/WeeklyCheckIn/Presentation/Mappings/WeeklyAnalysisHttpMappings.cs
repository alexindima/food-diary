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
            [.. page.Weeks.Select(ToHttpResponse)], page.NextBefore) { Availability = page.Availability };

    public static WeeklyAnalysisReportHttpResponse ToHttpResponse(this AnalysisReport report) =>
        new(report.Period.ToHttpResponse(), report.LoggedDays, report.ComparableDays, report.Limited,
            report.DiaryChanged, report.Summary, [.. report.Strengths.Select(ToHttpResponse)],
            [.. report.Observations.Select(ToHttpResponse)], [.. report.Recommendations.Select(ToHttpResponse)],
            report.Focus?.ToHttpResponse(), [.. report.Comparisons.Select(item =>
                new WeeklyAnalysisComparisonHttpResponse(item.Metric, item.Recorded, item.Goal, item.Days))]);

    private static WeeklyAnalysisSummaryHttpResponse ToHttpResponse(this AnalysisSummary value) =>
        new(value.Id, value.Trial, value.Status, value.LocalStart, value.LocalEnd,
            value.StartUtc, value.EndUtc, value.TimeZoneId, value.Viewed);

    private static WeeklyAnalysisAdviceHttpResponse ToHttpResponse(this AnalysisAdvice value) =>
        new(value.Title, value.Description, value.SuggestedFoods, value.TargetDays);
}
