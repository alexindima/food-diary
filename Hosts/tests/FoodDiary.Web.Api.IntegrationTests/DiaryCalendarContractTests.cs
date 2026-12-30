using System.Globalization;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.RegularExpressions;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using UglyToad.PdfPig;
using UglyToad.PdfPig.DocumentLayoutAnalysis.TextExtractor;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed partial class DiaryCalendarContractTests(PostgresApiWebApplicationFactory factory)
    : IClassFixture<PostgresApiWebApplicationFactory> {
    [RequiresDockerTheory]
    [InlineData("UTC", "2026-01-04", 24)]
    [InlineData("Asia/Kathmandu", "2026-01-04", 24)]
    [InlineData("America/Los_Angeles", "2026-03-08", 23)]
    [InlineData("America/Los_Angeles", "2025-11-02", 25)]
    [InlineData("Australia/Lord_Howe", "2026-04-05", 24.5)]
    public async Task DiaryWeeklyReportAndExports_UseTheSameLocalCalendar(string zoneId, string dayText, double dayHours) {
        var day = DateOnly.ParseExact(dayText, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        var zone = TimeZoneInfo.FindSystemTimeZoneById(zoneId);
        DateOnly monday = day.AddDays(-6);
        DateTime periodStart = Midnight(monday, zone);
        DateTime start = Midnight(day, zone);
        DateTime end = Midnight(day.AddDays(1), zone);
        Assert.Equal(dayHours, (end - start).TotalHours);

        using HttpClient client = factory.CreateClient();
        string email = $"diary-calendar-{Guid.NewGuid():N}@example.com";
        using HttpResponseMessage registration = await client.PostAsJsonAsync(
            "/api/v1/auth/register", new RegisterHttpRequest(email, "Password123!", "en"));
        registration.EnsureSuccessStatusCode();
        AuthenticationResponseCookies.ApplyBrowserSession(client, AuthenticationResponseCookies.ReadBrowserSession(registration));
        await client.GrantHealthTrackingConsentAsync();

        await SeedMealsAsync(email, start, end);
        await AddWaterAsync(client, periodStart.AddMicroseconds(-1), 700);
        await AddWaterAsync(client, periodStart, 500);
        await AddWaterAsync(client, start, 100);
        await AddWaterAsync(client, end.AddMicroseconds(-1), 200);
        await AddWaterAsync(client, end, 400);

        string range = $"dateFrom={Iso(start)}&dateTo={Iso(end)}&dateToExclusive=true&timeZoneId={Uri.EscapeDataString(zoneId)}";
        await AssertDiaryAndWeeklyTotalsAsync(client, zoneId, day, monday, range);
        await AssertDiaryPagesAsync(client, zoneId, day);
        await AssertExportsAsync(client, dayText, range);
    }

    private static async Task AssertDiaryPagesAsync(HttpClient client, string zoneId, DateOnly day) {
        string endpoint = $"/api/v1/meals/overview?timeZoneId={Uri.EscapeDataString(zoneId)}&includeFavorites=false";
        JsonElement history = await ReadJsonAsync(client, $"{endpoint}&groupByDay=true&limit=1&page=2");
        JsonElement page = history["allMeals"];
        JsonElement summary = Assert.Single(history["daySummaries"].EnumerateArray());
        Assert.Multiple(
            () => Assert.Equal(3, page["totalItems"].GetInt32()),
            () => Assert.Equal(3, page["totalPages"].GetInt32()),
            () => Assert.Equal(3, page["data"].GetArrayLength()),
            () => Assert.Equal(Calendar(day), summary["date"].GetString()),
            () => Assert.Equal(360, summary["totalCalories"].GetDouble()));

        JsonElement matches = await ReadJsonAsync(client, $"{endpoint}&diaryDate={Calendar(day)}&search=MIDNIGHT");
        JsonElement wholeDay = Assert.Single(matches["daySummaries"].EnumerateArray());
        Assert.Multiple(
            () => Assert.Equal(2, matches["allMeals"]["data"].GetArrayLength()),
            () => Assert.Equal(3, wholeDay["mealCount"].GetInt32()),
            () => Assert.Equal(360, wholeDay["totalCalories"].GetDouble()));

        string emptyDate = Calendar(day.AddDays(2));
        JsonElement empty = await ReadJsonAsync(client, $"{endpoint}&diaryDate={emptyDate}&stripStart={Calendar(day.AddDays(-3))}");
        JsonElement emptyDay = Assert.Single(empty["daySummaries"].EnumerateArray());
        Assert.Multiple(
            () => Assert.Empty(empty["allMeals"]["data"].EnumerateArray()),
            () => Assert.Equal(emptyDate, emptyDay["date"].GetString()),
            () => Assert.Equal(0, emptyDay["mealCount"].GetInt32()),
            () => Assert.Equal([Calendar(day.AddDays(-1)), Calendar(day), Calendar(day.AddDays(1))],
                empty["datesWithMeals"].EnumerateArray().Select(value => value.GetString()), StringComparer.Ordinal));
    }

    private async Task SeedMealsAsync(string email, DateTime start, DateTime end) {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = await db.Users.SingleAsync(user => user.Email == email);
        AddMeal(start.AddMicroseconds(-1), 1000, "previous-day");
        AddMeal(start, 100, "at-midnight");
        AddMeal(start.AddMinutes(30), 120, "after-midnight");
        AddMeal(end.AddMicroseconds(-1), 140, "last-microsecond");
        AddMeal(end, 2000, "next-day");
        await db.SaveChangesAsync();

        void AddMeal(DateTime timestamp, double calories, string comment) {
            var meal = Meal.Create(user.Id, timestamp, comment: comment);
            meal.ApplyNutrition(new MealNutritionUpdate(calories, 10, 5, 15, 2, 0, IsAutoCalculated: false));
            db.Meals.Add(meal);
        }
    }

    private static async Task AssertDiaryAndWeeklyTotalsAsync(
        HttpClient client, string zoneId, DateOnly day, DateOnly monday, string range) {
        JsonElement diary = await ReadJsonAsync(client, $"/api/v1/meals/overview?{range}&includeFavorites=false");
        Assert.Equal(3, diary["allMeals"]["totalItems"].GetInt32());
        JsonElement daySummary = Assert.Single(diary["daySummaries"].EnumerateArray());
        Assert.Equal(360, daySummary["totalCalories"].GetDouble());

        string zone = Uri.EscapeDataString(zoneId);
        int dashboardWater = 0;
        for (DateOnly date = monday; date <= day; date = date.AddDays(1)) {
            JsonElement dashboard = await ReadJsonAsync(client, $"/api/v1/dashboard?date={Calendar(date)}&timeZoneId={zone}&locale=en");
            dashboardWater += dashboard["hydration"]["totalMl"].GetInt32();
            if (date == day) {
                Assert.Equal(daySummary["totalCalories"].GetDouble(), dashboard["statistics"]["totalCalories"].GetDouble());
                Assert.Equal(3, dashboard["meals"]["total"].GetInt32());
            }
        }

        JsonElement weekly = await ReadJsonAsync(client, $"/api/v1/weekly-check-in?weekStart={Calendar(monday)}&timeZoneId={zone}");
        JsonElement nextWeek = await ReadJsonAsync(client, $"/api/v1/weekly-check-in?weekStart={Calendar(day.AddDays(1))}&timeZoneId={zone}");
        Assert.Multiple(
            () => Assert.Equal(800, dashboardWater),
            () => Assert.Equal(dashboardWater, weekly["thisWeek"]["totalHydrationMl"].GetInt32()),
            () => Assert.Equal(800 / 7, weekly["thisWeek"]["avgDailyHydrationMl"].GetInt32()),
            () => Assert.Equal(700, weekly["lastWeek"]["totalHydrationMl"].GetInt32()),
            () => Assert.Equal(400, nextWeek["thisWeek"]["totalHydrationMl"].GetInt32()),
            () => Assert.Equal(dashboardWater, nextWeek["lastWeek"]["totalHydrationMl"].GetInt32()),
            () => Assert.Equal(1360, weekly["thisWeek"]["totalCalories"].GetDouble()),
            () => Assert.Equal(4, weekly["thisWeek"]["mealsLogged"].GetInt32()));
    }

    private static async Task AssertExportsAsync(HttpClient client, string dayText, string range) {
        using HttpResponseMessage csv = await DownloadAsync(client, dayText, range, "csv");
        string csvText = await csv.Content.ReadAsStringAsync();
        string[] rows = csvText.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)[1..];
        Assert.Equal(3, rows.Length);
        Assert.All(rows, row => Assert.StartsWith(dayText + ",", row, StringComparison.Ordinal));
        Assert.EndsWith(",at-midnight", rows[0], StringComparison.Ordinal);
        Assert.EndsWith(",after-midnight", rows[1], StringComparison.Ordinal);
        Assert.EndsWith(",last-microsecond", rows[2], StringComparison.Ordinal);

        using HttpResponseMessage pdf = await DownloadAsync(client, dayText, range, "pdf");
        using var document = PdfDocument.Open(await pdf.Content.ReadAsByteArrayAsync());
        string summary = ContentOrderTextExtractor.GetText(document.GetPage(1));
        Assert.Equal(2, DailyCalories().Matches(summary).Count);
        string text = string.Join('\n', document.GetPages().Select(page => ContentOrderTextExtractor.GetText(page)));
        Assert.Contains($"{dayText} 00:00", text, StringComparison.Ordinal);
        Assert.Contains($"{dayText} 00:30", text, StringComparison.Ordinal);
        Assert.Contains($"{dayText} 23:59", text, StringComparison.Ordinal);
        Assert.DoesNotContain("previous-day", text, StringComparison.Ordinal);
        Assert.DoesNotContain("next-day", text, StringComparison.Ordinal);
    }

    private static async Task<HttpResponseMessage> DownloadAsync(HttpClient client, string dayText, string range, string format) {
        HttpResponseMessage response = await client.GetAsync($"/api/v1/export/diary?{range}&locale=en&format={format}");
        if (!response.IsSuccessStatusCode) {
            Assert.Fail(await response.Content.ReadAsStringAsync());
        }
        ContentDispositionHeaderValue? disposition = response.Content.Headers.ContentDisposition;
        Assert.Equal($"food-diary-{dayText}-to-{dayText}.{format}", (disposition?.FileNameStar ?? disposition?.FileName)?.Trim('"'));
        return response;
    }

    private static async Task AddWaterAsync(HttpClient client, DateTime instant, int amount) {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/hydrations") {
            Content = JsonContent.Create(new { TimestampUtc = instant, AmountMl = amount }),
        };
        request.Headers.Add("Idempotency-Key", Guid.NewGuid().ToString("D"));
        using HttpResponseMessage response = await client.SendAsync(request);
        Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
    }

    private static async Task<JsonElement> ReadJsonAsync(HttpClient client, string path) {
        using HttpResponseMessage response = await client.GetAsync(path);
        string body = await response.Content.ReadAsStringAsync();
        Assert.True(response.IsSuccessStatusCode, body);
        return JsonSerializer.Deserialize<JsonElement>(body);
    }

    private static string Calendar(DateOnly day) => day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    private static string Iso(DateTime instant) => Uri.EscapeDataString(instant.ToString("O", CultureInfo.InvariantCulture));
    private static DateTime Midnight(DateOnly day, TimeZoneInfo zone) => TimeZoneInfo.ConvertTimeToUtc(day.ToDateTime(TimeOnly.MinValue), zone);

    [GeneratedRegex(@"\b360\s+kcal\b", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase, matchTimeoutMilliseconds: 1000)]
    private static partial Regex DailyCalories();
}
