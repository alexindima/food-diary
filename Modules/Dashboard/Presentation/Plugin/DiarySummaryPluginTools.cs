using System.ComponentModel;
using System.Globalization;
using System.Text.Json;
using FoodDiary.Modules.Dashboard.Application.Services;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Results;
using Microsoft.AspNetCore.Http;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace FoodDiary.Modules.Dashboard.Presentation.Plugin;

[McpServerToolType]
public sealed class DiarySummaryPluginTools(IDashboardSnapshotBuilder dashboard, IHttpContextAccessor http) {
    private static readonly DashboardSnapshotSections SummarySections = new(
        IncludeStatistics: true, IncludeMeals: false, IncludeWeight: false, IncludeWaist: false, IncludeHydration: true,
        IncludeFasting: false, IncludeAdvice: false, IncludeLayout: false, IncludeExercise: false, IncludeTdee: false, IncludeCycle: false);

    [McpServerTool(Name = RecipePluginAccess.GetDaySummaryTool, Title = "Read FoodDiary daily totals", ReadOnly = true,
        Destructive = false, OpenWorld = false)]
    [McpMeta("securitySchemes", JsonValue = "[{\"type\":\"oauth2\",\"scopes\":[\"" + RecipePluginAccess.ReadDaySummaryScope + "\"]}]")]
    [Description("Read food and water totals and configured goals for one date in the account's time zone.")]
    public async Task<CallToolResult> GetDaySummaryAsync(
        [Description("Local calendar date in YYYY-MM-DD in the FoodDiary account's time zone.")] DateOnly date,
        CancellationToken cancellationToken) {
        if (date.Year is < 1900 or > 9998) {
            return Error("Provide the calendar date in YYYY-MM-DD format.");
        }

        Guid owner = RecipePluginAccess.GetOwner(http.HttpContext!.User);
        var request = new DashboardSnapshotRequest(owner, date.ToDateTime(TimeOnly.MinValue), DateTo: null,
            CultureInfo.CurrentUICulture.TwoLetterISOLanguageName, TrendDays: 7, Page: 1, PageSize: 1,
            Sections: SummarySections, UseUserTimeZone: true);
        Result<DashboardSnapshotModel> result = await dashboard.BuildAsync(request, cancellationToken);
        if (result.IsFailure) {
            return Error("FoodDiary could not read the daily summary. Check the date and account time zone.");
        }

        DashboardSnapshotModel day = result.Value;
        DashboardStatisticsModel stats = day.Statistics;
        double? calorieGoal = day.DailyGoal > 0 ? day.DailyGoal : null;
        JsonElement payload = JsonSerializer.SerializeToElement(new {
            date,
            caloriesKcal = stats.TotalCalories,
            calorieGoalKcal = calorieGoal,
            remainingCaloriesKcal = calorieGoal is { } goal ? Math.Max(0, goal - stats.TotalCalories) : (double?)null,
            proteinG = stats.AverageProteins,
            proteinGoalG = stats.ProteinGoal,
            fatG = stats.AverageFats,
            fatGoalG = stats.FatGoal,
            carbsG = stats.AverageCarbs,
            carbsGoalG = stats.CarbGoal,
            fiberG = stats.AverageFiber,
            fiberGoalG = stats.FiberGoal,
            waterMl = day.Hydration?.TotalMl,
            waterGoalMl = day.Hydration?.GoalMl,
        }, JsonSerializerOptions.Web);
        return new CallToolResult {
            Content = [new TextContentBlock { Text = payload.GetRawText() }],
            StructuredContent = payload,
        };
    }

    private static CallToolResult Error(string message) => new() {
        IsError = true,
        Content = [new TextContentBlock { Text = message }],
    };
}
