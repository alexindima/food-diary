using System.Text.Json;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Mappings;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyCheckIn;

using FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Requests;

namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class WeeklyCheckInHttpMappingsTests {
    [Fact]
    public void ToHttpResponse_PreservesTheExactTrialAndHistoryCursor() {
        var monday = new DateOnly(2026, 12, 7);
        var start = new DateTime(2026, 12, 9, 11, 15, 0, DateTimeKind.Utc);
        var trial = new AnalysisSummary(Guid.NewGuid(), Trial: true, "pending", monday.AddDays(2), monday.AddDays(9),
            start, start.AddDays(7), "Asia/Tokyo", Viewed: false) { ComparableDays = 3 };
        WeeklyAnalysisHistoryHttpResponse response = new AnalysisHistory(trial, trial, 8, [], monday, "trial").ToHttpResponse();
        Assert.Equal("trial", response.Availability);
        Assert.Equal(start.AddDays(7), response.Trial!.EndUtc);
        Assert.Equal(trial.Id, response.Selected!.Id);
        Assert.Equal(8, response.TrialLoggedDays);
        JsonElement wireTrial = JsonSerializer.SerializeToElement(response, JsonSerializerOptions.Web).GetProperty("trial");
        Assert.Equal("pending", wireTrial.GetProperty("status").GetString());
        Assert.Equal(3, wireTrial.GetProperty("comparableDays").GetInt32());
        Assert.Equal(monday, response.NextBefore);
    }

    [Fact]
    public void ToHttpResponse_MapsScheduledWeekAndExplanationsForOlderReports() {
        var monday = new DateOnly(2026, 12, 7);
        var start = monday.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        var past = new AnalysisSummary(Guid.NewGuid(), Trial: false, "insufficient", monday, monday.AddDays(6),
            start, start.AddDays(7), "UTC", Viewed: false) { LoggedDays = 6, ComparableDays = 3 };
        AnalysisSummary failed = past with {
            Id = Guid.NewGuid(),
            Status = "unavailable",
            FailureReason = "input_limit",
            LoggedDays = null,
            ComparableDays = null,
        };
        var page = new AnalysisHistory(Selected: null, Trial: null, TrialLoggedDays: null, [past, failed],
            NextBefore: null, "available") { ExpectingReport = true };
        WeeklyAnalysisHistoryHttpResponse response = page.ToHttpResponse();
        Assert.True(response.ExpectingReport);
        Assert.Null(response.Selected);
        Assert.Equal(6, response.Weeks[0].LoggedDays);
        Assert.Equal(3, response.Weeks[0].ComparableDays);
        Assert.Equal("input_limit", response.Weeks[1].FailureReason);
    }

    [Fact]
    public void ToHttpResponse_MeasurementsBelongOnlyToTheOptionalDetailProjection() {
        var monday = new DateOnly(2026, 12, 7);
        var start = monday.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
        var period = new AnalysisSummary(Guid.NewGuid(), Trial: false, "ready", monday, monday.AddDays(6),
            start, start.AddDays(7), "UTC", Viewed: true);
        var report = new AnalysisReport(period, 6, 4, Limited: false, DiaryChanged: false, "Saved", [], [], [], Focus: null, []);
        Assert.Null(report.ToHttpResponse().BodyTrend);
        var weight = new AnalysisBodyMetric(71.3, monday.AddDays(3), 5, monday.AddDays(-14), monday,
            72.1, 71.4, 2, 3, -0.7, 70);
        var trend = new AnalysisBodyTrend(monday.AddDays(-21), period.LocalEnd, weight, Waist: null);
        WeeklyAnalysisReportHttpResponse response = (report with { BodyTrend = trend }).ToHttpResponse();
        Assert.Equal(new WeeklyAnalysisBodyTrendHttpResponse(trend.LocalStart, trend.LocalEnd,
            new WeeklyAnalysisBodyMetricHttpResponse(71.3, monday.AddDays(3), 5, monday.AddDays(-14), monday,
                72.1, 71.4, 2, 3, -0.7, 70), Waist: null), response.BodyTrend);
    }

    [Fact]
    public void ToQuery_MapsUserIdAndWeekStart() {
        var userId = Guid.NewGuid();
        var weekStart = new DateOnly(2026, 4, 6);

        GetWeeklyCheckInQuery query = new GetWeeklyCheckInHttpQuery(weekStart).ToQuery(userId);

        Assert.Equal(userId, query.UserId);
        Assert.Equal(weekStart, query.WeekStart);
    }

    [Fact]
    public void WeeklyCheckInModel_ToHttpResponse_MapsAllFields() {
        var monday = new DateOnly(2026, 4, 6);
        var thisWeek = new WeekSummaryModel(14000, 2000, 120, 80, 250, 21, 7, 75.0, 74.5, 80.0, 79.5, 14000, 2000) {
            AvgLoggedCalories = 2000,
            AvgLoggedProteins = 120,
            AvgLoggedFats = 80,
            AvgLoggedCarbs = 250,
            AvgLoggedHydrationMl = 2800,
            HydrationDaysLogged = 5,
            Days = [new WeekDayModel(monday, 5, 1950, 500, 620, 730, 80, 20)],
        };
        var lastWeek = new WeekSummaryModel(13000, 1857, 110, 85, 230, 18, 6, 75.5, 75.0, 80.5, 80.0, 12000, 1714);
        var trends = new WeekTrendModel(1000, 10, -5, 20, -0.5, -0.5, 2000, 3);
        var suggestions = new List<string> { "Keep up the good work!", "Try to log more meals" };
        var model = new WeeklyCheckInModel(thisWeek, lastWeek, trends, suggestions);

        WeeklyCheckInHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(14000, response.ThisWeek.TotalCalories),
            () => Assert.Equal(2000, response.ThisWeek.AvgDailyCalories),
            () => Assert.Equal(120, response.ThisWeek.AvgProteins),
            () => Assert.Equal(7, response.ThisWeek.DaysLogged),
            () => Assert.Equal(75.0, response.ThisWeek.WeightStart),
            () => Assert.Equal(14000, response.ThisWeek.TotalHydrationMl));
        Assert.Equal(2000, response.ThisWeek.AvgLoggedCalories);
        Assert.Equal(120, response.ThisWeek.AvgLoggedProteins);
        Assert.Equal(80, response.ThisWeek.AvgLoggedFats);
        Assert.Equal(250, response.ThisWeek.AvgLoggedCarbs);
        Assert.Equal(2800, response.ThisWeek.AvgLoggedHydrationMl);
        Assert.Equal(5, response.ThisWeek.HydrationDaysLogged);
        Assert.Equal(new WeekDayHttpResponse(monday, 5, 1950, 500, 620, 730, 80, 20), Assert.Single(response.ThisWeek.Days));

        Assert.Equal(13000, response.LastWeek.TotalCalories);
        Assert.Equal(6, response.LastWeek.DaysLogged);

        Assert.Multiple(
            () => Assert.Equal(1000, response.Trends.CalorieChange),
            () => Assert.Equal(-0.5, response.Trends.WeightChange),
            () => Assert.Equal(2000, response.Trends.HydrationChange));

        Assert.Equal(2, response.Suggestions.Count);
    }

    [Fact]
    public void WeeklyCheckInModel_ToHttpResponse_WithNullWeightAndWaist() {
        var summary = new WeekSummaryModel(0, 0, 0, 0, 0, 0, 0, WeightStart: null, WeightEnd: null, WaistStart: null, WaistEnd: null, 0, 0);
        var trends = new WeekTrendModel(0, 0, 0, 0, WeightChange: null, WaistChange: null, 0, 0);
        var model = new WeeklyCheckInModel(summary, summary, trends, []);

        WeeklyCheckInHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Null(response.ThisWeek.WeightStart),
            () => Assert.Null(response.ThisWeek.WaistEnd),
            () => Assert.Null(response.Trends.WeightChange));
        Assert.Empty(response.Suggestions);
    }
}
