using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePostgresApiFlowTests {
    [RequiresDockerFact]
    public async Task MealReplacement_PreservesOmittedContentOrRejectsLossAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        JsonElement product = await CreateMeasuredProductAsync(client, "Meal", calories: 150);
        var items = new[] { new { productId = product.GetProperty("id").GetGuid(), amount = 100 } };
        DateTime date = DateTime.UtcNow.Date.AddHours(8);
        var aiSessions = new[] { new {
            source = "Text",
            items = new[] { new { nameEn = "Apple", amount = 100, unit = "g", calories = 52, proteins = 0.3, fats = 0.2, carbs = 14, fiber = 2.4, alcohol = 0 } },
        }, };
        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/v1/meals", new { date, items, aiSessions });
        await AssertStatusCodeAsync(HttpStatusCode.Created, created);
        JsonElement original = await created.Content.ReadFromJsonAsync<JsonElement>();
        string path = $"/api/v1/meals/{original.GetProperty("id").GetGuid()}";
        string edit = await EditorRoute.ForCurrentAsync(client, path);
        foreach (object patch in new object[] { new { date, items }, new { date, aiSessions } }) {
            using HttpResponseMessage rejected = await client.PatchAsJsonAsync(edit, patch);
            await AssertStatusCodeAsync(HttpStatusCode.BadRequest, rejected);
            JsonElement unchanged = await client.GetFromJsonAsync<JsonElement>(path);
            Assert.Equal(202, unchanged.GetProperty("totalCalories").GetDouble());
            Assert.Equal(1, unchanged.GetProperty("items").GetArrayLength());
            Assert.Equal(1, unchanged.GetProperty("aiSessions").GetArrayLength());
        }

        using HttpResponseMessage manual = await client.PatchAsJsonAsync(edit, new {
            date,
            items,
            aiSessions = Array.Empty<object>(),
            isNutritionAutoCalculated = false,
            manualCalories = 350,
            manualProteins = 12,
            manualFats = 13,
            manualCarbs = 25,
            manualFiber = 1,
            manualAlcohol = 0,
        });
        await AssertStatusCodeAsync(HttpStatusCode.OK, manual);
        edit = await EditorRoute.ForCurrentAsync(client, path);
        foreach (object patch in new object[] { new { date, items }, new { date, items, manualCalories = 375 } }) {
            using HttpResponseMessage rejected = await client.PatchAsJsonAsync(edit, patch);
            await AssertStatusCodeAsync(HttpStatusCode.BadRequest, rejected);
        }
        JsonElement saved = await client.GetFromJsonAsync<JsonElement>(path);
        Assert.False(saved.GetProperty("isNutritionAutoCalculated").GetBoolean());
        Assert.Equal(350, saved.GetProperty("manualCalories").GetDouble());
        Assert.Equal(0, saved.GetProperty("aiSessions").GetArrayLength());
        using HttpResponseMessage automatic = await client.PatchAsJsonAsync(edit, new { date, items, isNutritionAutoCalculated = true });
        await AssertStatusCodeAsync(HttpStatusCode.OK, automatic);
        Assert.Equal(150, (await automatic.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("totalCalories").GetDouble());
    }

    [RequiresDockerFact]
    public async Task StatisticsSummary_LocalPeriodAndDatabasePrecisionUseTheRequestedBoundsAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        const string day = "/api/v1/statistics/summary?timeZoneId=Asia%2FTbilisi&dateFrom=2025-01-01T20:00:00Z&quantizationDays=1&dateTo=";
        JsonElement one = await client.GetFromJsonAsync<JsonElement>(day + "2025-01-02T19:59:59.999Z");
        JsonElement empty = Assert.Single(one.GetProperty("days").EnumerateArray());
        Assert.Multiple(
            () => Assert.Equal("2025-01-02", empty.GetProperty("date").GetString()),
            () => Assert.Equal(JsonValueKind.Null, empty.GetProperty("waterMl").ValueKind),
            () => Assert.Empty(empty.GetProperty("meals").EnumerateArray()));
        foreach (string series in new[] { "weight", "waist" }) {
            Assert.Equal(1, one.GetProperty(series).GetArrayLength());
            Assert.Equal(new DateTime(2025, 1, 2, 0, 0, 0, DateTimeKind.Utc), one.GetProperty(series)[0].GetProperty("startDate").GetDateTime());
        }

        const string year = day + "2026-01-02T19:59:59.999Z";
        JsonElement full = await client.GetFromJsonAsync<JsonElement>(year);
        Assert.Equal(366, full.GetProperty("weight").GetArrayLength());
        Assert.Equal(366, full.GetProperty("waist").GetArrayLength());
        Assert.Equal(366, full.GetProperty("days").GetArrayLength());
        Assert.Equal("2026-01-02", full.GetProperty("days")[365].GetProperty("date").GetString());
        using HttpResponseMessage excessive = await client.GetAsync(year + "&bodyDateFrom=2025-01-01&bodyDateTo=2026-01-02");
        await AssertStatusCodeAsync(HttpStatusCode.BadRequest, excessive);

        JsonElement product = await CreateMeasuredProductAsync(client, "Boundary", calories: 150);
        DateTime date = DateTime.UtcNow.Date.AddHours(8);
        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/v1/meals", new {
            date,
            items = new[] { new { productId = product.GetProperty("id").GetGuid(), amount = 100 } },
        });
        await AssertStatusCodeAsync(HttpStatusCode.Created, created);
        using var drink = new HttpRequestMessage(HttpMethod.Post, "/api/v1/hydrations") {
            Content = JsonContent.Create(new { TimestampUtc = date, AmountMl = 350 }),
        };
        drink.Headers.Add("Idempotency-Key", Guid.NewGuid().ToString("D"));
        using HttpResponseMessage logged = await client.SendAsync(drink);
        Assert.True(logged.IsSuccessStatusCode, await logged.Content.ReadAsStringAsync());
        JsonElement daily = await client.GetFromJsonAsync<JsonElement>(
            $"/api/v1/statistics/summary?timeZoneId=Asia%2FTbilisi&dateFrom={date:O}&dateTo={date:O}&quantizationDays=1");
        JsonElement tracked = Assert.Single(daily.GetProperty("days").EnumerateArray());
        JsonElement meal = Assert.Single(tracked.GetProperty("meals").EnumerateArray());
        Assert.Multiple(
            () => Assert.Equal(350, tracked.GetProperty("waterMl").GetInt32()),
            () => Assert.Equal([0, 0, 350, 0, 0], tracked.GetProperty("waterByTimeMl").EnumerateArray().Select(item => item.GetInt32())),
            () => Assert.Equal(150, meal.GetProperty("calories").GetDouble()),
            () => Assert.Equal(1, meal.GetProperty("mealCount").GetInt32()));
        foreach (int ticks in new[] { 0, 1, 5, 9 }) {
            string route = ticks is 0 or 1 ? "/api/v1/statistics" : "/api/v1/statistics/summary";
            string zone = ticks == 9 ? "&timeZoneId=Asia%2FTbilisi" : string.Empty;
            JsonElement response = await client.GetFromJsonAsync<JsonElement>(
                $"{route}?dateFrom={date.AddTicks(ticks):O}&dateTo={date.AddTicks(9):O}&quantizationDays=1{zone}");
            JsonElement buckets = response.ValueKind == JsonValueKind.Array ? response : response.GetProperty("nutrition");
            Assert.Equal(ticks == 0 ? 150 : 0, buckets[0].GetProperty("totalCalories").GetDouble());
        }
    }

    [RequiresDockerFact]
    public async Task DiaryStatistics_MoveDuringFirstDayReadCountsTheMealOnceAsync() {
        var firstDay = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var resume = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        await using WebApplicationFactory<Program> app = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services => {
            ServiceDescriptor original = services.Last(service => service.ServiceType == typeof(IMealNutritionStatisticsReadService));
            services.AddScoped<IMealNutritionStatisticsReadService>(provider => new PausedRead(
                (IMealNutritionStatisticsReadService)original.ImplementationFactory!(provider), firstDay, resume));
        }));
        using HttpClient client = app.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        JsonElement product = await CreateMeasuredProductAsync(client, "Moved", calories: 150);
        DateTime date = DateTime.UtcNow.Date.AddDays(-6).AddHours(12);
        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/v1/meals", new {
            date,
            items = new[] { new { productId = product.GetProperty("id").GetGuid(), amount = 400 } },
        });
        await AssertStatusCodeAsync(HttpStatusCode.Created, created);
        JsonElement meal = await created.Content.ReadFromJsonAsync<JsonElement>();
        string path = $"/api/v1/meals/{meal.GetProperty("id").GetGuid()}";
        string edit = await EditorRoute.ForCurrentAsync(client, path);
        const string summary = "/api/v1/statistics/diary-summary?days=7";
        Task<JsonElement> reading = client.GetFromJsonAsync<JsonElement>(summary);
        try {
            await firstDay.Task.WaitAsync(TimeSpan.FromSeconds(10));
            using HttpResponseMessage moved = await client.PatchAsJsonAsync(edit, new { date = date.AddDays(1) });
            await AssertStatusCodeAsync(HttpStatusCode.OK, moved);
        } finally {
            resume.TrySetResult();
        }

        JsonElement during = await reading;
        JsonElement after = await client.GetFromJsonAsync<JsonElement>(summary);
        Assert.Equal(600, during.GetProperty("totalCalories").GetDouble());
        Assert.Equal(1, during.GetProperty("mealCount").GetInt32());
        Assert.Equal(600, during.GetProperty("days")[0].GetProperty("calories").GetDouble());
        Assert.Equal(600, after.GetProperty("days")[1].GetProperty("calories").GetDouble());
    }

    [ExcludeFromCodeCoverage]
    private sealed class PausedRead(IMealNutritionStatisticsReadService inner, TaskCompletionSource firstDay,
        TaskCompletionSource resume) : IMealNutritionStatisticsReadService {
        public async Task<Result<IReadOnlyList<MealNutritionStatisticsBucket>>> GetStatisticsAsync(
            UserId userId, DateTime dateFrom, DateTime dateTo, int quantizationDays,
            CancellationToken cancellationToken = default, TimeZoneInfo? timeZone = null) {
            Result<IReadOnlyList<MealNutritionStatisticsBucket>> result = await inner.GetStatisticsAsync(
                userId, dateFrom, dateTo, quantizationDays, cancellationToken, timeZone);
            if (firstDay.TrySetResult()) {
                await resume.Task.WaitAsync(cancellationToken);
            }
            return result;
        }
    }
}
