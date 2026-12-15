using System.Globalization;
using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Favorites.Presentation.Features.FavoriteMeals.Requests;
using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Modules.Products.Presentation.Requests;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class MealPostgresApiFlowTests(PostgresApiWebApplicationFactory factory)
    : IClassFixture<PostgresApiWebApplicationFactory> {
    private static readonly JsonSerializerOptions JsonOptions = new() {
        PropertyNameCaseInsensitive = true,
    };

    [RequiresDockerFact]
    public async Task CreateUpdateReadMeal_PersistsItemsAndOverviewPayloadAgainstPostgres() {
        HttpClient client = factory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        ProductPayload product = await CreateMealProductAsync(client);
        var createdExpected = new ExpectedMeal(
            Date: new DateTime(2026, 6, 19, 12, 30, 0, DateTimeKind.Utc),
            MealType: "Lunch",
            Comment: "Postgres meal flow created",
            Amount: 180,
            PreMealSatietyLevel: 2,
            PostMealSatietyLevel: 4,
            TotalCalories: 216,
            TotalProteins: 18,
            TotalFats: 9,
            TotalCarbs: 36,
            TotalFiber: 5.4,
            TotalAlcohol: 0);

        HttpResponseMessage createResponse = await client.PostAsJsonAsync(
            "/api/v1/meals",
            CreateMealRequest(createdExpected, product.Id));
        MealPayload? meal = await createResponse.Content.ReadFromJsonAsync<MealPayload>(JsonOptions);

        await AssertStatusCodeAsync(HttpStatusCode.Created, createResponse);
        Assert.NotNull(meal);

        await AssertMealDetailAsync(client, meal.Id, product.Id, createdExpected);
        await AssertMealListAsync(client, meal.Id, product.Id, createdExpected);
        await AssertMealOverviewAsync(client, meal.Id, product.Id, createdExpected);

        var updatedExpected = new ExpectedMeal(
            Date: new DateTime(2026, 6, 19, 19, 45, 0, DateTimeKind.Utc),
            MealType: "Dinner",
            Comment: "Postgres meal flow updated",
            Amount: 220,
            PreMealSatietyLevel: 1,
            PostMealSatietyLevel: 5,
            TotalCalories: 264,
            TotalProteins: 22,
            TotalFats: 11,
            TotalCarbs: 44,
            TotalFiber: 6.6,
            TotalAlcohol: 0);

        HttpResponseMessage updateResponse = await client.PatchAsJsonAsync(
            await EditorRoute.ForCurrentAsync(client, $"/api/v1/meals/{meal.Id}"),
            UpdateMealRequest(updatedExpected, product.Id));

        await AssertStatusCodeAsync(HttpStatusCode.OK, updateResponse);
        await AssertMealDetailAsync(client, meal.Id, product.Id, updatedExpected);
        await AssertMealListAsync(client, meal.Id, product.Id, updatedExpected);
        await AssertMealOverviewAsync(client, meal.Id, product.Id, updatedExpected);
    }

    [RequiresDockerFact]
    public async Task HiddenIngredient_CommentEditPreservesTheMealSnapshotAndFavoriteAsync() {
        using HttpClient owner = factory.CreateClient();
        using HttpClient diarist = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(owner, await RegisterAndGetBrowserSessionAsync(owner));
        AuthenticationResponseCookies.ApplyBrowserSession(diarist, await RegisterAndGetBrowserSessionAsync(diarist));
        using HttpResponseMessage product = await owner.PostAsJsonAsync("/api/v1/products",
            new CreateProductHttpRequest(Barcode: null, "Garden greens", Brand: null, "Vegetable",
                Category: null, Description: null, Comment: null, ImageUrl: null, ImageAssetId: null,
                "G", 100, 100, 100, 3, 1, 20, 3, 0, "Public"));
        await AssertStatusCodeAsync(HttpStatusCode.Created, product);
        Guid productId = (await product.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        var date = new DateTime(2026, 6, 20, 12, 0, 0, DateTimeKind.Utc);
        MealItemHttpRequest[] items = [new(productId, RecipeId: null, 120)];
        using HttpResponseMessage added = await diarist.PostAsJsonAsync("/api/v1/meals",
            new CreateMealHttpRequest(date, "Lunch", "Original", ImageUrl: null, ImageAssetId: null, items));
        await AssertStatusCodeAsync(HttpStatusCode.Created, added);
        JsonElement meal = await added.Content.ReadFromJsonAsync<JsonElement>();
        Guid mealId = meal.GetProperty("id").GetGuid();
        string path = $"/api/v1/meals/{mealId}";
        JsonElement row = meal.GetProperty("items")[0];
        Assert.Equal(72, row.GetProperty("productQualityScore").GetInt32());
        Assert.Equal("green", row.GetProperty("productQualityGrade").GetString());
        using HttpResponseMessage favorite = await diarist.PostAsJsonAsync("/api/v1/favorite-meals",
            new AddFavoriteMealHttpRequest(mealId, "Saved lunch"));
        favorite.EnsureSuccessStatusCode();
        JsonElement detail = await diarist.GetFromJsonAsync<JsonElement>(path);
        Assert.True(detail.GetProperty("isFavorite").GetBoolean());
        Guid favoriteId = detail.GetProperty("favoriteMealId").GetGuid();
        Assert.NotEqual(Guid.Empty, favoriteId);
        Assert.Equal(72, detail.GetProperty("items")[0].GetProperty("productQualityScore").GetInt32());

        using HttpResponseMessage hidden = await owner.PatchAsJsonAsync($"/api/v1/products/{productId}", new { visibility = "Private" });
        await AssertStatusCodeAsync(HttpStatusCode.OK, hidden);
        using HttpResponseMessage edited = await diarist.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(diarist, path),
            new UpdateMealHttpRequest(date, "Lunch", "Updated", ImageUrl: null, ImageAssetId: null, items));
        await AssertStatusCodeAsync(HttpStatusCode.OK, edited);
        JsonElement result = await edited.Content.ReadFromJsonAsync<JsonElement>();
        JsonElement reloaded = await diarist.GetFromJsonAsync<JsonElement>(path);
        JsonElement listed = await diarist.GetFromJsonAsync<JsonElement>("/api/v1/meals?page=1&limit=10");
        foreach (JsonElement saved in new[] { result, reloaded, listed.GetProperty("data")[0] }) {
            Assert.Equal("Updated", saved.GetProperty("comment").GetString());
            Assert.True(saved.GetProperty("isFavorite").GetBoolean());
            Assert.Equal(favoriteId, saved.GetProperty("favoriteMealId").GetGuid());
            Assert.Equal(120, saved.GetProperty("totalCalories").GetDouble());
            JsonElement item = saved.GetProperty("items")[0];
            Assert.Equal(row.GetProperty("id").GetGuid(), item.GetProperty("id").GetGuid());
            Assert.Equal("Garden greens", item.GetProperty("productName").GetString());
            // Nutrition is historical. The private catalog no longer supplies its 15-point type bonus.
            Assert.Equal(57, item.GetProperty("productQualityScore").GetInt32());
        }
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Meals.Application.Commands.UpdateMeal.UpdateMealCommand")]
    public async Task MovingAMealIntoAGap_ReconcilesTheThreeDayStreakOnceAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        ProductPayload product = await CreateMealProductAsync(client);
        var firstDay = new DateTime(2026, 6, 1, 12, 0, 0, DateTimeKind.Utc);
        var input = new ExpectedMeal(firstDay, "Lunch", "Streak", Amount: 180, PreMealSatietyLevel: 2,
            PostMealSatietyLevel: 4, TotalCalories: 216, TotalProteins: 18, TotalFats: 9,
            TotalCarbs: 36, TotalFiber: 5.4, TotalAlcohol: 0);
        Guid lastId = Guid.Empty;
        foreach (int offset in new[] { 0, 1, 3 }) {
            using HttpResponseMessage response = await client.PostAsJsonAsync("/api/v1/meals",
                CreateMealRequest(input with { Date = firstDay.AddDays(offset), }, product.Id));
            await AssertStatusCodeAsync(HttpStatusCode.Created, response);
            MealPayload? saved = await response.Content.ReadFromJsonAsync<MealPayload>(JsonOptions);
            Assert.NotNull(saved);
            lastId = saved.Id;
        }

        await using AsyncServiceScope read = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = read.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var lastMealId = new MealId(lastId);
        UserId owner = await db.Meals.Where(meal => meal.Id == lastMealId)
            .Select(meal => meal.UserId).SingleAsync();
        async Task<int> ReconcileAndCountAsync() {
            await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
            await scope.ServiceProvider.GetRequiredService<IAchievementEvaluationOutboxProcessor>().ProcessDueAsync(50);
            return await db.UserAchievements.CountAsync(a => a.UserId == owner && a.AchievementKey == "streak_3");
        }

        Assert.Equal(0, await ReconcileAndCountAsync());
        UpdateMealHttpRequest correction = UpdateMealRequest(input with { Date = firstDay.AddDays(2), }, product.Id);
        using HttpResponseMessage update = await client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(client, $"/api/v1/meals/{lastId}"), correction);
        await AssertStatusCodeAsync(HttpStatusCode.OK, update);

        Assert.Equal(1, await ReconcileAndCountAsync());
        Assert.Equal(1, await ReconcileAndCountAsync());
    }

    private static CreateMealHttpRequest CreateMealRequest(ExpectedMeal expected, Guid productId) =>
        new(
            expected.Date,
            expected.MealType,
            expected.Comment,
            ImageUrl: null,
            ImageAssetId: null,
            [new MealItemHttpRequest(productId, RecipeId: null, expected.Amount)],
            AiSessions: null,
            IsNutritionAutoCalculated: true,
            ManualCalories: null,
            ManualProteins: null,
            ManualFats: null,
            ManualCarbs: null,
            ManualFiber: null,
            ManualAlcohol: null,
            expected.PreMealSatietyLevel,
            expected.PostMealSatietyLevel);

    private static UpdateMealHttpRequest UpdateMealRequest(ExpectedMeal expected, Guid productId) =>
        new(
            expected.Date,
            expected.MealType,
            expected.Comment,
            ImageUrl: null,
            ImageAssetId: null,
            [new MealItemHttpRequest(productId, RecipeId: null, expected.Amount)],
            AiSessions: null,
            IsNutritionAutoCalculated: true,
            ManualCalories: null,
            ManualProteins: null,
            ManualFats: null,
            ManualCarbs: null,
            ManualFiber: null,
            ManualAlcohol: null,
            expected.PreMealSatietyLevel,
            expected.PostMealSatietyLevel);

    private static async Task AssertMealDetailAsync(HttpClient client, Guid mealId, Guid productId, ExpectedMeal expected) {
        HttpResponseMessage response = await client.GetAsync($"/api/v1/meals/{mealId}").ConfigureAwait(false);
        await AssertStatusCodeAsync(HttpStatusCode.OK, response).ConfigureAwait(false);

        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync().ConfigureAwait(false));
        AssertMealJson(json.RootElement, mealId, productId, expected);
    }

    private static async Task AssertMealListAsync(HttpClient client, Guid mealId, Guid productId, ExpectedMeal expected) {
        HttpResponseMessage response = await client.GetAsync("/api/v1/meals?page=1&limit=10").ConfigureAwait(false);
        await AssertStatusCodeAsync(HttpStatusCode.OK, response).ConfigureAwait(false);

        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync().ConfigureAwait(false));
        JsonElement meal = json.RootElement
            .GetProperty("data")
            .EnumerateArray()
            .Single(item => item.GetProperty("id").GetGuid() == mealId);

        AssertMealJson(meal, mealId, productId, expected);
    }

    private static async Task AssertMealOverviewAsync(HttpClient client, Guid mealId, Guid productId, ExpectedMeal expected) {
        HttpResponseMessage response = await client.GetAsync("/api/v1/meals/overview?page=1&limit=10&favoriteLimit=10").ConfigureAwait(false);
        await AssertStatusCodeAsync(HttpStatusCode.OK, response).ConfigureAwait(false);

        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync().ConfigureAwait(false));
        JsonElement meal = json.RootElement["allMeals"]
            ["data"]
            .EnumerateArray()
            .Single(item => item.GetProperty("id").GetGuid() == mealId);

        AssertMealJson(meal, mealId, productId, expected);
    }

    private static void AssertMealJson(JsonElement meal, Guid mealId, Guid productId, ExpectedMeal expected) {
        Assert.Equal(mealId, meal.GetProperty("id").GetGuid());
        Assert.Equal(expected.MealType, meal.GetProperty("mealType").GetString());
        Assert.Equal(expected.Comment, meal.GetProperty("comment").GetString());
        Assert.True(meal.GetProperty("isNutritionAutoCalculated").GetBoolean());
        Assert.Equal(expected.PreMealSatietyLevel, meal.GetProperty("preMealSatietyLevel").GetInt32());
        Assert.Equal(expected.PostMealSatietyLevel, meal.GetProperty("postMealSatietyLevel").GetInt32());
        Assert.Equal(expected.TotalCalories, meal.GetProperty("totalCalories").GetDouble(), precision: 2);
        Assert.Equal(expected.TotalProteins, meal.GetProperty("totalProteins").GetDouble(), precision: 2);
        Assert.Equal(expected.TotalFats, meal.GetProperty("totalFats").GetDouble(), precision: 2);
        Assert.Equal(expected.TotalCarbs, meal.GetProperty("totalCarbs").GetDouble(), precision: 2);
        Assert.Equal(expected.TotalFiber, meal.GetProperty("totalFiber").GetDouble(), precision: 2);
        Assert.Equal(expected.TotalAlcohol, meal.GetProperty("totalAlcohol").GetDouble(), precision: 2);

        JsonElement item = Assert.Single(meal.GetProperty("items").EnumerateArray());
        Assert.Equal(mealId, item.GetProperty("mealId").GetGuid());
        Assert.Equal(productId, item.GetProperty("productId").GetGuid());
        Assert.Equal(expected.Amount, item.GetProperty("amount").GetDouble(), precision: 2);
        Assert.Equal("Postgres Meal Ingredient", item.GetProperty("productName").GetString());
        Assert.Equal("G", item.GetProperty("productBaseUnit").GetString());
        Assert.Equal(100, item.GetProperty("productBaseAmount").GetDouble(), precision: 2);
        Assert.Equal(120, item.GetProperty("productCaloriesPerBase").GetDouble(), precision: 2);
        Assert.Equal(10, item.GetProperty("productProteinsPerBase").GetDouble(), precision: 2);
        Assert.Equal(5, item.GetProperty("productFatsPerBase").GetDouble(), precision: 2);
        Assert.Equal(20, item.GetProperty("productCarbsPerBase").GetDouble(), precision: 2);
        Assert.Equal(3, item.GetProperty("productFiberPerBase").GetDouble(), precision: 2);
        Assert.Equal(0, item.GetProperty("productAlcoholPerBase").GetDouble(), precision: 2);
        Assert.Equal("Manual", item.GetProperty("origin").GetString());
    }

    private static async Task<ProductPayload> CreateMealProductAsync(HttpClient client) {
        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/products",
            new CreateProductHttpRequest(
                Barcode: null,
                "Postgres Meal Ingredient",
                Brand: "Meal Test",
                "Grain",
                Category: "Pantry",
                Description: "Ingredient for meal flow",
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
                "Private")).ConfigureAwait(false);

        await AssertStatusCodeAsync(HttpStatusCode.Created, response).ConfigureAwait(false);
        ProductPayload? payload = await response.Content.ReadFromJsonAsync<ProductPayload>(JsonOptions).ConfigureAwait(false);
        Assert.NotNull(payload);
        return payload;
    }

    private static async Task<string> RegisterAndGetBrowserSessionAsync(HttpClient client) {
        string email = $"postgres-meal-tests-{Guid.NewGuid():N}@example.com";
        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new RegisterHttpRequest(email, "Password123!", "en")).ConfigureAwait(false);

        AuthPayload? payload = await response.Content.ReadFromJsonAsync<AuthPayload>(JsonOptions).ConfigureAwait(false);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.NotNull(payload);
        Assert.False(string.IsNullOrWhiteSpace(payload.SessionId));
        string browserSession = AuthenticationResponseCookies.ReadBrowserSession(response);
        await client.GrantHealthTrackingConsentAsync(browserSession);
        return browserSession;
    }

    private static async Task AssertStatusCodeAsync(HttpStatusCode expected, HttpResponseMessage response) {
        if (response.StatusCode == expected) {
            return;
        }

        string body = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
        Assert.Fail(
            string.Create(CultureInfo.InvariantCulture, $"Expected status {(int)expected} ({expected}), got {(int)response.StatusCode} ({response.StatusCode}). Body: {body}"));
    }

    [ExcludeFromCodeCoverage]
    private sealed record AuthPayload(string SessionId, string RefreshToken, AuthUserPayload User);

    [ExcludeFromCodeCoverage]
    private sealed record AuthUserPayload(string Email);

    [ExcludeFromCodeCoverage]
    private sealed record ProductPayload(Guid Id);

    [ExcludeFromCodeCoverage]
    private sealed record MealPayload(Guid Id);

    [ExcludeFromCodeCoverage]
    private sealed record ExpectedMeal(
        DateTime Date,
        string MealType,
        string Comment,
        double Amount,
        int PreMealSatietyLevel,
        int PostMealSatietyLevel,
        double TotalCalories,
        double TotalProteins,
        double TotalFats,
        double TotalCarbs,
        double TotalFiber,
        double TotalAlcohol);
}
