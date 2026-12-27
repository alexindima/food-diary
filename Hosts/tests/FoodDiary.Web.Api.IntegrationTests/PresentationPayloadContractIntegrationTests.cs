using FoodDiary.Modules.Cycles.Domain.Contracts.Enums;
using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Cycles.Presentation.Requests;
using FoodDiary.Modules.Hydration.Presentation.Requests;
using FoodDiary.Modules.Images.Presentation.Requests;
using FoodDiary.Modules.Products.Presentation.Requests;
using FoodDiary.Modules.Recipes.Presentation.Requests;
using FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Requests;
using FoodDiary.Modules.Users.Presentation.Requests;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class PresentationPayloadContractIntegrationTests(
    ApiWebApplicationFactory apiFactory,
    TestAuthApiWebApplicationFactory testAuthFactory)
    : IClassFixture<ApiWebApplicationFactory>, IClassFixture<TestAuthApiWebApplicationFactory> {
    private static readonly JsonSerializerOptions JsonOptions = new() {
        PropertyNameCaseInsensitive = true,
    };
    private static readonly JsonSerializerOptions IndentedJsonOptions = new() {
        WriteIndented = true,
    };

    [RequiresDockerFact]
    public async Task AdminUsers_WithAdminRole_MatchesNormalizedPayloadSnapshot() {
        HttpClient client = testAuthFactory.CreateClient();
        string registeredEmail = $"admin-users-{Guid.NewGuid():N}@example.com";

        HttpResponseMessage registerResponse = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new RegisterHttpRequest(registeredEmail, "Password123!", "en"));
        registerResponse.EnsureSuccessStatusCode();

        Guid registeredId;
        DateTime trialStartedAt = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()).UtcDateTime.AddHours(-1);
        DateTime trialEndsAt = trialStartedAt.AddDays(7);
        await using (AsyncServiceScope scope = testAuthFactory.Services.CreateAsyncScope()) {
            FoodDiaryDbContext context = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            User registered = await context.Users.SingleAsync(account => account.Email == registeredEmail);
            registered.StartPremiumTrial(trialStartedAt, TimeSpan.FromDays(7));
            registeredId = registered.Id.Value;
            await context.SaveChangesAsync();
        }

        client.DefaultRequestHeaders.Clear();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.RoleHeader, PresentationRoleNames.Admin);

        HttpResponseMessage response = await client.GetAsync("/api/v1/admin/users");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        string actual = JsonSerializer.Serialize(
            BuildAdminUsersSnapshot(json.RootElement),
            IndentedJsonOptions);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await AssertPayloadSnapshotAsync("admin-users-list", actual);

        JsonElement listed = json.RootElement.GetProperty("data").EnumerateArray().Single(user => user.GetProperty("id").GetGuid() == registeredId);
        using HttpResponseMessage detailResponse = await client.GetAsync($"/api/v1/admin/users/{registeredId}");
        detailResponse.EnsureSuccessStatusCode();
        using var detail = JsonDocument.Parse(await detailResponse.Content.ReadAsStringAsync());
        JsonElement premium = listed.GetProperty("premiumAccess");
        Assert.Multiple(
            () => Assert.True(premium.GetProperty("hasTrialAccess").GetBoolean()),
            () => Assert.False(premium.GetProperty("hasRoleAccess").GetBoolean()),
            () => Assert.Equal(trialStartedAt, premium.GetProperty("trialStartedAtUtc").GetDateTime()),
            () => Assert.Equal(trialEndsAt, premium.GetProperty("trialEndsAtUtc").GetDateTime()),
            () => Assert.True(JsonElement.DeepEquals(premium, detail.RootElement.GetProperty("premiumAccess"))));
    }

    [RequiresDockerFact]
    public async Task RecipeById_AfterCreate_MatchesNormalizedPayloadSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage productResponse = await client.PostAsJsonAsync(
            "/api/v1/products",
            new CreateProductHttpRequest(
                Barcode: null,
                "Recipe Contract Product",
                Brand: null,
                "Unknown",
                Category: null,
                Description: null,
                Comment: null,
                ImageUrl: null,
                ImageAssetId: null,
                "G",
                100,
                100,
                120,
                10,
                5,
                20,
                3,
                0,
                "Private"));
        Assert.Equal(HttpStatusCode.Created, productResponse.StatusCode);
        Assert.NotNull(productResponse.Headers.Location);

        using var productJson = JsonDocument.Parse(await productResponse.Content.ReadAsStringAsync());
        Guid productId = productJson.RootElement.GetProperty("id").GetGuid();

        var createRequest = new CreateRecipeHttpRequest(
            "Integration Recipe",
            "Contract test recipe",
            Comment: null,
            "main_courses",
            ImageUrl: null,
            ImageAssetId: null,
            10,
            20,
            2,
            "private",
            CalculateNutritionAutomatically: false,
            420,
            25,
            15,
            30,
            5,
            0,
            [
                new RecipeStepHttpRequest(
                    "Prepare",
                    "Mix all ingredients.",
                    [
                        new RecipeIngredientHttpRequest(productId, NestedRecipeId: null, 2.5),
                    ],
                    ImageUrl: null,
                    ImageAssetId: null),
            ]);

        HttpResponseMessage createResponse = await client.PostAsJsonAsync("/api/v1/recipes", createRequest);
        Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode);
        Assert.NotNull(createResponse.Headers.Location);

        using var createdJson = JsonDocument.Parse(await createResponse.Content.ReadAsStringAsync());
        Guid recipeId = createdJson.RootElement.GetProperty("id").GetGuid();

        HttpResponseMessage getResponse = await client.GetAsync($"/api/v1/recipes/{recipeId}");
        using var recipeJson = JsonDocument.Parse(await getResponse.Content.ReadAsStringAsync());
        string actual = JsonSerializer.Serialize(
            BuildRecipeSnapshot(recipeJson.RootElement),
            IndentedJsonOptions);

        Assert.Equal(HttpStatusCode.OK, getResponse.StatusCode);
        await AssertPayloadSnapshotAsync("recipe-by-id", actual);
    }

    [RequiresDockerFact]
    public async Task Statistics_ForEmptyRange_MatchesNormalizedPayloadSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage response = await client.GetAsync("/api/v1/statistics?dateFrom=2026-03-01&dateTo=2026-03-07&quantizationDays=1");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        string actual = JsonSerializer.Serialize(
            BuildStatisticsSnapshot(json.RootElement),
            IndentedJsonOptions);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await AssertPayloadSnapshotAsync("statistics-empty-range", actual);
    }

    [RequiresDockerFact]
    public async Task ShoppingListCurrent_AfterCreate_MatchesNormalizedPayloadSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage createResponse = await client.PostAsJsonAsync(
            "/api/v1/shopping-lists",
            new CreateShoppingListHttpRequest(
                "Weekend Shopping",
                [
                    new ShoppingListItemHttpRequest(
                        Id: null,
                        ProductId: null,
                        Name: "Milk",
                        Amount: 2,
                        Unit: "Ml",
                        Category: "Dairy",
                        Aisle: null,
                        Note: null,
                        IsChecked: false,
                        CheckedOnUtc: null,
                        SortOrder: 1),
                ]));
        Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode);
        Assert.NotNull(createResponse.Headers.Location);

        HttpResponseMessage currentResponse = await client.GetAsync("/api/v1/shopping-lists/current");
        using var json = JsonDocument.Parse(await currentResponse.Content.ReadAsStringAsync());
        string actual = JsonSerializer.Serialize(
            BuildShoppingListSnapshot(json.RootElement),
            IndentedJsonOptions);

        Assert.Equal(HttpStatusCode.OK, currentResponse.StatusCode);
        await AssertPayloadSnapshotAsync("shopping-list-current", actual);
    }

    [RequiresDockerFact]
    public async Task CurrentCycle_AfterCreate_MatchesNormalizedPayloadSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage createResponse = await client.PostAsJsonAsync(
            "/api/v1/cycles",
            new CreateCycleHttpRequest(
                TrackingStartDate: new DateTime(2026, 3, 10, 0, 0, 0, DateTimeKind.Utc),
                Mode: (int)CycleTrackingMode.PeriodTracking,
                AverageCycleLength: 28,
                AveragePeriodLength: 5,
                LutealLength: 14,
                IsRegular: true,
                IsOnboardingComplete: true,
                ShowFertilityEstimates: true,
                DiscreetNotifications: true,
                Notes: "Integration cycle",
                Goal: (int)CycleTrackingGoal.PeriodAwareness,
                ReproductiveState: (int)CycleReproductiveState.Cycling,
                HideFromDashboard: false,
                CycleTrackingConsentGranted: true,
                NutritionInsightsConsentGranted: true,
                FertilitySignalsConsentGranted: true));
        createResponse.EnsureSuccessStatusCode();

        HttpResponseMessage currentResponse = await client.GetAsync("/api/v1/cycles/current");
        using var json = JsonDocument.Parse(await currentResponse.Content.ReadAsStringAsync());
        string actual = JsonSerializer.Serialize(
            BuildCycleSnapshot(json.RootElement),
            IndentedJsonOptions);

        Assert.Equal(HttpStatusCode.OK, currentResponse.StatusCode);
        await AssertPayloadSnapshotAsync("cycle-current", actual);
    }

    [RequiresDockerFact]
    public async Task DashboardSnapshot_ForNewUser_MatchesNormalizedPayloadSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage response = await client.GetAsync("/api/v1/dashboard?date=2026-03-26&page=1&pageSize=10&locale=en&trendDays=7");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        string actual = JsonSerializer.Serialize(
            BuildDashboardSnapshot(json.RootElement),
            IndentedJsonOptions);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await AssertPayloadSnapshotAsync("dashboard-snapshot", actual);
    }

    [RequiresDockerFact]
    public async Task UserInfo_AfterRegister_MatchesNormalizedPayloadSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage response = await client.GetAsync("/api/v1/users/info");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        string actual = JsonSerializer.Serialize(
            BuildUserInfoSnapshot(json.RootElement),
            IndentedJsonOptions);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await AssertPayloadSnapshotAsync("user-info", actual);
    }

    [RequiresDockerFact]
    public async Task UserMeasurementSystem_IsRestoredOnAnotherClientAndUnrelatedEditsPreserveIt() {
        using HttpClient client = apiFactory.CreateClient();
        string session = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, session);
        const string path = "/api/v1/users/info";
        using var initial = JsonDocument.Parse(await client.GetStringAsync(path));
        Assert.Equal("metric", initial.RootElement.GetProperty("measurementSystem").GetString());

        using HttpResponseMessage saved = await client.PatchAsJsonAsync(path, new { measurementSystem = "imperial" });
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        using HttpResponseMessage locale = await client.PatchAsJsonAsync(path, new { timeZoneId = "Europe/Moscow" });
        Assert.Equal(HttpStatusCode.OK, locale.StatusCode);
        using HttpResponseMessage invalid = await client.PatchAsJsonAsync(path, new { measurementSystem = "unknown" });
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);

        using HttpClient otherClient = apiFactory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(otherClient, session);
        using var overview = JsonDocument.Parse(await otherClient.GetStringAsync("/api/v1/users/overview"));
        JsonElement user = overview.RootElement.GetProperty("user");
        Assert.Equal("imperial", user.GetProperty("measurementSystem").GetString());
        Assert.Equal("Europe/Moscow", user.GetProperty("timeZoneId").GetString());
    }

    [RequiresDockerFact]
    public async Task UserAppearance_SurfaceStyle_IsPersistedAndValidated() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);
        HttpResponseMessage saved = await client.PatchAsJsonAsync("/api/v1/users/preferences/appearance",
            new { theme = "dark", uiStyle = "modern", surfaceStyle = "matte" });
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        HttpResponseMessage legacy = await client.PatchAsJsonAsync("/api/v1/users/preferences/appearance", new { theme = "leaf" });
        Assert.Equal(HttpStatusCode.OK, legacy.StatusCode);
        HttpResponseMessage invalid = await client.PatchAsJsonAsync("/api/v1/users/preferences/appearance", new { surfaceStyle = "unknown" });
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        using var info = JsonDocument.Parse(await client.GetStringAsync("/api/v1/users/info"));
        Assert.Equal("matte", info.RootElement.GetProperty("surfaceStyle").GetString());
        Assert.Equal("leaf", info.RootElement.GetProperty("theme").GetString());
        Assert.Equal("modern", info.RootElement.GetProperty("uiStyle").GetString());
    }

    [RequiresDockerFact]
    public async Task WeeklyAnalysis_EmptyHistoryAndIndependentPushPreferenceDoNotGrantConsent() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);
        const string reports = "/api/v1/weekly-check-in/analyses";
        HttpResponseMessage response = await client.GetAsync(reports + "?weekStart=2026-12-07");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var page = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal(0, page.RootElement.GetProperty("weeks").GetArrayLength());
        string missing = $"{reports}/{Guid.NewGuid():D}";
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync(missing)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PutAsync(missing + "/viewed", content: null)).StatusCode);

        const string preferences = "/api/v1/notifications/preferences";
        HttpResponseMessage saved = await client.PutAsJsonAsync(preferences, new { weeklyAnalysisPushEnabled = true });
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        using var settings = JsonDocument.Parse(await client.GetStringAsync(preferences));
        Assert.True(settings.RootElement.GetProperty("weeklyAnalysisPushEnabled").GetBoolean());
        Assert.False(settings.RootElement.GetProperty("pushNotificationsEnabled").GetBoolean());
        using var privacy = JsonDocument.Parse(await client.GetStringAsync("/api/v1/users/privacy"));
        Assert.True(!privacy.RootElement.TryGetProperty("weeklyAnalysisAcceptedAtUtc", out JsonElement accepted) ||
            accepted.ValueKind == JsonValueKind.Null);
    }

    [RequiresDockerFact]
    public async Task UserOverview_AfterRegister_MatchesNormalizedPayloadSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage response = await client.GetAsync("/api/v1/users/overview");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        string actual = JsonSerializer.Serialize(
            BuildUserOverviewSnapshot(json.RootElement),
            IndentedJsonOptions);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await AssertPayloadSnapshotAsync("user-overview", actual);
    }

    [RequiresDockerFact]
    public async Task HydrationDaily_AfterCreate_MatchesNormalizedPayloadSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        string email = $"hydration-snapshot-{Guid.NewGuid():N}@example.com";
        string accessToken = await RegisterAndGetBrowserSessionAsync(client, email);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);
        client.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString("D"));

        // The frozen snapshot date needs its own goal, rather than today's registration defaults.
        await using (AsyncServiceScope scope = apiFactory.Services.CreateAsyncScope()) {
            FoodDiaryDbContext context = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            User user = await context.Users.SingleAsync(account => account.Email == email);
            using IDisposable clock = DomainTime.Override(new SnapshotTimeProvider(new DateTimeOffset(2026, 3, 26, 0, 0, 0, TimeSpan.Zero)));
            user.UpdateActivity(hydrationGoal: 1800);
            await context.SaveChangesAsync();
        }

        var createRequest = new CreateHydrationEntryHttpRequest(
            new DateTime(2026, 3, 26, 9, 30, 0, DateTimeKind.Utc),
            450);
        HttpResponseMessage createResponse = await client.PostAsJsonAsync("/api/v1/hydrations", createRequest);
        HttpResponseMessage replayResponse = await client.PostAsJsonAsync("/api/v1/hydrations", createRequest);
        string createdPayload = await createResponse.Content.ReadAsStringAsync();
        string replayedPayload = await replayResponse.Content.ReadAsStringAsync();

        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Created, createResponse.StatusCode),
            () => Assert.Equal(HttpStatusCode.Created, replayResponse.StatusCode),
            () => Assert.Equal(createdPayload, replayedPayload));

        HttpResponseMessage response = await client.GetAsync("/api/v1/hydrations/daily?dateUtc=2026-03-26");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        string actual = JsonSerializer.Serialize(
            BuildHydrationDailySnapshot(json.RootElement),
            IndentedJsonOptions);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(1800, json.RootElement.GetProperty("goalMl").GetDouble());
        await AssertPayloadSnapshotAsync("hydration-daily", actual);
    }

    [RequiresDockerFact]
    public async Task AiUsageMe_WithAuthenticatedUser_MatchesNormalizedPayloadSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage response = await client.GetAsync("/api/v1/ai/usage/me");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        string actual = JsonSerializer.Serialize(
            BuildAiUsageSnapshot(json.RootElement),
            IndentedJsonOptions);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await AssertPayloadSnapshotAsync("ai-usage-me", actual);
    }

    [RequiresDockerFact]
    public async Task DesiredWeight_AfterUpdate_MatchesNormalizedPayloadSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage updateResponse = await client.PutAsJsonAsync(
            await EditorRoute.ForCurrentAsync(client, "/api/v1/users/desired-weight"),
            new UpdateDesiredWeightHttpRequest(72.5));
        updateResponse.EnsureSuccessStatusCode();

        HttpResponseMessage response = await client.GetAsync("/api/v1/users/desired-weight");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        string actual = JsonSerializer.Serialize(
            BuildDesiredWeightSnapshot(json.RootElement),
            IndentedJsonOptions);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await AssertPayloadSnapshotAsync("desired-weight", actual);
    }

    [RequiresDockerFact]
    public async Task DesiredWaist_AfterUpdate_MatchesNormalizedPayloadSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage updateResponse = await client.PutAsJsonAsync(
            await EditorRoute.ForCurrentAsync(client, "/api/v1/users/desired-waist"),
            new UpdateDesiredWaistHttpRequest(81.5));
        updateResponse.EnsureSuccessStatusCode();

        HttpResponseMessage response = await client.GetAsync("/api/v1/users/desired-waist");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        string actual = JsonSerializer.Serialize(
            BuildDesiredWaistSnapshot(json.RootElement),
            IndentedJsonOptions);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await AssertPayloadSnapshotAsync("desired-waist", actual);
    }

    [RequiresDockerFact]
    public async Task DesiredWaist_BeforeMeasurements_FirstMeasurementStartsPersistedGoal() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);
        client.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString("N"));
        (await client.PutAsJsonAsync(await EditorRoute.ForCurrentAsync(client, "/api/v1/users/desired-waist"), new UpdateDesiredWaistHttpRequest(75)))
            .EnsureSuccessStatusCode();
        using (var pending = JsonDocument.Parse(await client.GetStringAsync("/api/v1/users/desired-waist"))) {
            Assert.Equal(JsonValueKind.Null, pending.RootElement.GetProperty("startWaistCm").ValueKind);
            Assert.Equal(JsonValueKind.Null, pending.RootElement.GetProperty("startedAtUtc").ValueKind);
        }
        HttpResponseMessage measurement = await client.PostAsJsonAsync("/api/v1/waist-entries", new { date = DateTime.UtcNow.Date, circumferenceCm = 80.5 });
        Assert.True(measurement.IsSuccessStatusCode, await measurement.Content.ReadAsStringAsync());
        using var started = JsonDocument.Parse(await client.GetStringAsync("/api/v1/users/desired-waist"));
        Assert.Equal(75, started.RootElement.GetProperty("desiredWaistCm").GetDouble());
        Assert.Equal(80.5, started.RootElement.GetProperty("startWaistCm").GetDouble());
        Assert.Equal(JsonValueKind.String, started.RootElement.GetProperty("startedAtUtc").ValueKind);
    }

    [RequiresDockerFact]
    public async Task WeightGoalHistory_AfterGoalReplacement_MatchesNormalizedPayloadSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        (await client.PostAsJsonAsync("/api/v1/weight-entries", new { date = DateTime.UtcNow.Date, weightKg = 80 }))
            .EnsureSuccessStatusCode();

        (await client.PutAsJsonAsync(await EditorRoute.ForCurrentAsync(client, "/api/v1/users/desired-weight"), new UpdateDesiredWeightHttpRequest(72.5)))
            .EnsureSuccessStatusCode();
        (await client.PutAsJsonAsync(await EditorRoute.ForCurrentAsync(client, "/api/v1/users/desired-weight"), new UpdateDesiredWeightHttpRequest(73)))
            .EnsureSuccessStatusCode();

        HttpResponseMessage response = await client.GetAsync("/api/v1/users/weight-goals/page?limit=10");
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        JsonElement[] goals = [.. json.RootElement.GetProperty("items").EnumerateArray()];
        string actual = JsonSerializer.Serialize(
            new JsonObject {
                ["count"] = goals.Length,
                ["statuses"] = ToJsonArray(goals.Select(goal => goal.GetProperty("status").GetString() ?? string.Empty)),
                ["allHaveStartDates"] = goals.All(goal => goal.GetProperty("startedAtUtc").ValueKind == JsonValueKind.String),
                ["completedHasEndWeightKg"] = goals.Single(goal => string.Equals(
                    goal.GetProperty("status").GetString(),
                    "Replaced",
                    StringComparison.Ordinal))
                    .GetProperty("endWeightKg").ValueKind == JsonValueKind.Number,
            },
            IndentedJsonOptions);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await AssertPayloadSnapshotAsync("weight-goal-history", actual);
    }

    [RequiresDockerFact]
    public async Task WaistGoalHistory_AfterGoalReplacement_MatchesNormalizedPayloadSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);
        client.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString("N"));

        (await client.PostAsJsonAsync("/api/v1/waist-entries", new { date = DateTime.UtcNow.Date, circumferenceCm = 90 }))
            .EnsureSuccessStatusCode();

        (await client.PutAsJsonAsync(await EditorRoute.ForCurrentAsync(client, "/api/v1/users/desired-waist"), new UpdateDesiredWaistHttpRequest(81.5)))
            .EnsureSuccessStatusCode();
        (await client.PutAsJsonAsync(await EditorRoute.ForCurrentAsync(client, "/api/v1/users/desired-waist"), new UpdateDesiredWaistHttpRequest(80)))
            .EnsureSuccessStatusCode();

        HttpResponseMessage response = await client.GetAsync("/api/v1/users/waist-goals/page?limit=10");
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        JsonElement[] goals = [.. json.RootElement.GetProperty("items").EnumerateArray()];
        string actual = JsonSerializer.Serialize(
            new JsonObject {
                ["count"] = goals.Length,
                ["statuses"] = ToJsonArray(goals.Select(goal => goal.GetProperty("status").GetString() ?? string.Empty)),
                ["allHaveStartDates"] = goals.All(goal => goal.GetProperty("startedAtUtc").ValueKind == JsonValueKind.String),
                ["completedHasEndWaistCm"] = goals.Single(goal => string.Equals(
                    goal.GetProperty("status").GetString(),
                    "Replaced",
                    StringComparison.Ordinal))
                    .GetProperty("endWaistCm").ValueKind == JsonValueKind.Number,
            },
            IndentedJsonOptions);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await AssertPayloadSnapshotAsync("waist-goal-history", actual);
    }

    [RequiresDockerFact]
    public async Task ImageUploadUrl_WithValidPayload_MatchesNormalizedPayloadSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/images/upload-url",
            new GetImageUploadUrlHttpRequest("payload-photo.jpg", "image/jpeg", 4096));
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        string actual = JsonSerializer.Serialize(
            BuildImageUploadUrlSnapshot(json.RootElement),
            IndentedJsonOptions);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        await AssertPayloadSnapshotAsync("image-upload-url", actual);
    }

    private static async Task<string> RegisterAndGetBrowserSessionAsync(HttpClient client, string? email = null) {
        email ??= $"api-tests-{Guid.NewGuid():N}@example.com";
        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new RegisterHttpRequest(email, "Password123!", "en")).ConfigureAwait(false);
        response.EnsureSuccessStatusCode();

        AuthPayload? payload = await response.Content.ReadFromJsonAsync<AuthPayload>(JsonOptions).ConfigureAwait(false);
        Assert.NotNull(payload);
        Assert.False(string.IsNullOrWhiteSpace(payload.SessionId));
        string browserSession = AuthenticationResponseCookies.ReadBrowserSession(response);
        await client.GrantHealthTrackingConsentAsync(browserSession);
        return browserSession;
    }

    [ExcludeFromCodeCoverage]
    private sealed class SnapshotTimeProvider(DateTimeOffset now) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private static JsonObject BuildAdminUsersSnapshot(JsonElement root) {
        JsonElement data = root.GetProperty("data");
        string[] firstUserKeys = data.GetArrayLength() > 0
            ? [.. data[0].EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)]
            : [];

        return new JsonObject {
            ["keys"] = ToJsonArray(root.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["dataCount"] = data.GetArrayLength(),
            ["firstUserKeys"] = ToJsonArray(firstUserKeys),
            ["premiumAccessKeys"] = ToJsonArray(data[0].GetProperty("premiumAccess").EnumerateObject()
                .Select(property => property.Name).Order(StringComparer.Ordinal)),
        };
    }

    private static JsonObject BuildRecipeSnapshot(JsonElement root) {
        JsonElement steps = root.GetProperty("steps");
        JsonElement firstStep = steps[0];
        JsonElement ingredients = firstStep.GetProperty("ingredients");
        string[] firstIngredientKeys = [.. ingredients[0].EnumerateObject()
            .Select(property => property.Name)
            .Order(StringComparer.Ordinal)];

        return new JsonObject {
            ["keys"] = ToJsonArray(root.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["name"] = root.GetProperty("name").GetString(),
            ["servings"] = root.GetProperty("servings").GetInt32(),
            ["visibility"] = root.GetProperty("visibility").GetString(),
            ["isOwnedByCurrentUser"] = root.GetProperty("isOwnedByCurrentUser").GetBoolean(),
            ["stepsCount"] = steps.GetArrayLength(),
            ["stepKeys"] = ToJsonArray(firstStep.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["firstIngredientKeys"] = ToJsonArray(firstIngredientKeys),
        };
    }

    private static JsonObject BuildStatisticsSnapshot(JsonElement root) {
        string[] firstItemKeys = root.GetArrayLength() > 0
            ? [.. root[0].EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)]
            : [];

        return new JsonObject {
            ["isArray"] = root.ValueKind == JsonValueKind.Array,
            ["count"] = root.GetArrayLength(),
            ["firstItemKeys"] = ToJsonArray(firstItemKeys),
        };
    }

    private static JsonObject BuildShoppingListSnapshot(JsonElement root) {
        JsonElement items = root.GetProperty("items");
        JsonElement firstItem = items[0];

        return new JsonObject {
            ["keys"] = ToJsonArray(root.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["name"] = root.GetProperty("name").GetString(),
            ["itemsCount"] = items.GetArrayLength(),
            ["itemKeys"] = ToJsonArray(firstItem.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
        };
    }

    private static JsonObject BuildCycleSnapshot(JsonElement root) {
        JsonElement predictions = root.GetProperty("predictions");

        return new JsonObject {
            ["keys"] = ToJsonArray(root.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["averageCycleLength"] = root.GetProperty("averageCycleLength").GetInt32(),
            ["averagePeriodLength"] = root.GetProperty("averagePeriodLength").GetInt32(),
            ["lutealLength"] = root.GetProperty("lutealLength").GetInt32(),
            ["bleedingEntriesCount"] = root.GetProperty("bleedingEntries").GetArrayLength(),
            ["dayNotesCount"] = root.GetProperty("dayNotes").GetArrayLength(),
            ["symptomsCount"] = root.GetProperty("symptoms").GetArrayLength(),
            ["factorsCount"] = root.GetProperty("factors").GetArrayLength(),
            ["fertilitySignalsCount"] = root.GetProperty("fertilitySignals").GetArrayLength(),
            ["menstrualEpisodesCount"] = root.GetProperty("menstrualEpisodes").GetArrayLength(),
            ["predictionKeys"] = ToJsonArray(predictions.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
        };
    }

    private static JsonObject BuildDashboardSnapshot(JsonElement root) {
        return new JsonObject {
            ["keys"] = ToJsonArray(root.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["weeklyCaloriesCount"] = root.GetProperty("weeklyCalories").GetArrayLength(),
            ["statisticsKeys"] = ToJsonArray(root.GetProperty("statistics").EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["mealsKeys"] = ToJsonArray(root.GetProperty("meals").EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["weightKeys"] = ToJsonArray(root.GetProperty("weight").EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["waistKeys"] = ToJsonArray(root.GetProperty("waist").EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
        };
    }

    private static JsonObject BuildUserInfoSnapshot(JsonElement root) {
        JsonElement dashboardLayout = root.GetProperty("dashboardLayout");
        string email = root.GetProperty("email").GetString() ?? string.Empty;

        return new JsonObject {
            ["keys"] = ToJsonArray(root.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["emailDomain"] = email.Contains('@', StringComparison.Ordinal) ? email.Split('@')[1] : string.Empty,
            ["language"] = root.TryGetProperty("language", out JsonElement language) ? language.GetString() : null,
            ["isActive"] = root.GetProperty("isActive").GetBoolean(),
            ["isEmailConfirmed"] = root.GetProperty("isEmailConfirmed").GetBoolean(),
            ["dashboardLayoutKeys"] = dashboardLayout.ValueKind == JsonValueKind.Object
                ? ToJsonArray(dashboardLayout.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal))
                : [],
        };
    }

    private static JsonObject BuildUserOverviewSnapshot(JsonElement root) {
        JsonElement user = root.GetProperty("user");
        JsonElement notificationPreferences = root.GetProperty("notificationPreferences");
        JsonElement webPushSubscriptions = root.GetProperty("webPushSubscriptions");
        JsonElement dietologistRelationship = root.GetProperty("dietologistRelationship");

        return new JsonObject {
            ["keys"] = ToJsonArray(root.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["userKeys"] = ToJsonArray(user.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["notificationPreferenceKeys"] = ToJsonArray(
                notificationPreferences.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["webPushSubscriptionsCount"] = webPushSubscriptions.GetArrayLength(),
            ["dietologistRelationshipIsNull"] = dietologistRelationship.ValueKind == JsonValueKind.Null,
        };
    }

    private static JsonObject BuildHydrationDailySnapshot(JsonElement root) {
        return new JsonObject {
            ["keys"] = ToJsonArray(root.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["dateUtc"] = root.GetProperty("dateUtc").GetDateTime().ToString("O"),
            ["totalMl"] = root.GetProperty("totalMl").GetInt32(),
            ["hasGoalMl"] = root.TryGetProperty("goalMl", out JsonElement goal) && goal.ValueKind is not JsonValueKind.Null,
        };
    }

    private static JsonObject BuildAiUsageSnapshot(JsonElement root) {
        return new JsonObject {
            ["keys"] = ToJsonArray(root.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["inputLimit"] = root.GetProperty("inputLimit").GetInt64(),
            ["outputLimit"] = root.GetProperty("outputLimit").GetInt64(),
            ["inputUsed"] = root.GetProperty("inputUsed").GetInt64(),
            ["outputUsed"] = root.GetProperty("outputUsed").GetInt64(),
            ["inputReserved"] = root.GetProperty("inputReserved").GetInt64(),
            ["outputReserved"] = root.GetProperty("outputReserved").GetInt64(),
            ["inputEstimated"] = root.GetProperty("inputEstimated").GetInt64(),
            ["outputEstimated"] = root.GetProperty("outputEstimated").GetInt64(),
            ["inputRemaining"] = root.GetProperty("inputRemaining").GetInt64(),
            ["outputRemaining"] = root.GetProperty("outputRemaining").GetInt64(),
            ["hasResetAtUtc"] = root.TryGetProperty("resetAtUtc", out JsonElement resetAtUtc) && resetAtUtc.ValueKind == JsonValueKind.String,
        };
    }

    private static JsonObject BuildDesiredWeightSnapshot(JsonElement root) {
        return new JsonObject {
            ["keys"] = ToJsonArray(root.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["desiredWeightKg"] = root.GetProperty("desiredWeightKg").GetDouble(),
            ["startWeightKg"] = root.GetProperty("startWeightKg").ValueKind == JsonValueKind.Null ? null : JsonValue.Create(root.GetProperty("startWeightKg").GetDouble()),
            ["hasStartedAtUtc"] = root.TryGetProperty("startedAtUtc", out JsonElement startedAtUtc)
                && startedAtUtc.ValueKind == JsonValueKind.String,
        };
    }

    private static JsonObject BuildDesiredWaistSnapshot(JsonElement root) {
        return new JsonObject {
            ["keys"] = ToJsonArray(root.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["desiredWaistCm"] = root.GetProperty("desiredWaistCm").GetDouble(),
            ["startWaistCm"] = root.GetProperty("startWaistCm").ValueKind == JsonValueKind.Null ? null : JsonValue.Create(root.GetProperty("startWaistCm").GetDouble()),
            ["hasStartedAtUtc"] = root.GetProperty("startedAtUtc").ValueKind == JsonValueKind.String,
        };
    }

    private static JsonObject BuildImageUploadUrlSnapshot(JsonElement root) {
        string uploadUrl = root.GetProperty("uploadUrl").GetString() ?? string.Empty;
        string fileUrl = root.GetProperty("fileUrl").GetString() ?? string.Empty;

        return new JsonObject {
            ["keys"] = ToJsonArray(root.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal)),
            ["uploadUrlHost"] = Uri.TryCreate(uploadUrl, UriKind.Absolute, out Uri? uploadUri) ? uploadUri.Host : string.Empty,
            ["uploadUrlHasSignature"] = uploadUrl.Contains("X-Amz-Signature=", StringComparison.Ordinal),
            ["fileUrlHost"] = Uri.TryCreate(fileUrl, UriKind.Absolute, out Uri? fileUri) ? fileUri.Host : string.Empty,
            ["assetIdIsGuid"] = root.GetProperty("assetId").GetGuid() != Guid.Empty,
        };
    }

    private static JsonArray ToJsonArray(IEnumerable<string> values) {
        var array = new JsonArray();
        foreach (string value in values) {
            array.Add(value);
        }

        return array;
    }

    private static async Task AssertPayloadSnapshotAsync(string scenario, string actual) {
        string snapshotPath = SnapshotPathResolver.GetPath("payload-contract-snapshots.json");
        JsonObject snapshotRoot = JsonNode.Parse(await File.ReadAllTextAsync(snapshotPath).ConfigureAwait(false))!.AsObject();
        if (string.Equals(Environment.GetEnvironmentVariable("UPDATE_CONTRACT_SNAPSHOTS"), "1", StringComparison.Ordinal)) {
            snapshotRoot[scenario] = JsonNode.Parse(actual);
            await File.WriteAllTextAsync(
                snapshotPath,
                snapshotRoot.ToJsonString(IndentedJsonOptions).ReplaceLineEndings("\n")).ConfigureAwait(false);
        }

        string? expected = snapshotRoot[scenario]?.ToJsonString(IndentedJsonOptions);

        Assert.NotNull(expected);
        Assert.Equal(
            expected.ReplaceLineEndings("\n").TrimEnd(),
            actual.ReplaceLineEndings("\n").TrimEnd());
    }

    [ExcludeFromCodeCoverage]
    private sealed record AuthPayload(string SessionId);
}
