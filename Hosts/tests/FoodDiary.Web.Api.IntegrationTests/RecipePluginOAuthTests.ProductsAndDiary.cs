using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePluginOAuthTests {
    [RequiresDockerFact]
    public async Task ProductSearchAndRecipeIngredientsRespectScopeOwnershipAndNutritionBasis() {
        using HttpClient browser = CreateBrowser(WebOrigin, cookies: true);
        using HttpClient other = CreateBrowser(WebOrigin, cookies: true);
        using HttpClient oauth = CreateBrowser(Origin, cookies: false);
        await RegisterBrowserAsync(browser);
        await RegisterBrowserAsync(other);
        const string productScopes = RecipePluginAccess.ReadProductsScope + " " + RecipePluginAccess.CreateProductsScope;
        string owner = (await ConnectAsync(browser, oauth, productScopes + " " + RecipePluginAccess.RecipeScope))
            .GetProperty("access_token").GetString()!;
        string reader = (await ConnectAsync(other, oauth, RecipePluginAccess.ReadProductsScope + " " + RecipePluginAccess.RecipeScope))
            .GetProperty("access_token").GetString()!;

        const string barcode = "0019387154681";
        var nutrition = new { caloriesKcal = 400, proteinG = 10, fatG = 8, carbsG = 70, fiberG = 6, alcoholG = 0 };
        var create = new {
            name = "Integration oat crunch",
            barcode,
            unit = "g",
            baseAmount = 100,
            defaultPortionAmount = 35,
            productType = "Grain",
            nutrition,
        };
        Assert.False(IsToolSuccess(await CallAsync(oauth, reader, RecipePluginAccess.CreateProductTool, create)));
        Assert.False(IsToolSuccess(await CallAsync(oauth, owner, RecipePluginAccess.CreateProductTool, new {
            create.name,
            create.barcode,
            create.unit,
            baseAmount = 35,
            create.defaultPortionAmount,
            create.productType,
            create.nutrition,
        })));

        JsonElement product = Payload(await CallAsync(oauth, owner, RecipePluginAccess.CreateProductTool, create));
        Guid productId = product.GetProperty("id").GetGuid();
        Assert.Equal("Private", product.GetProperty("visibility").GetString());
        Assert.Equal(productId, SavedId(await CallAsync(oauth, owner, RecipePluginAccess.CreateProductTool, create)));
        var search = new { query = barcode };
        JsonElement ownResults = Payload(await CallAsync(oauth, owner, RecipePluginAccess.SearchProductsTool, search));
        JsonElement otherResults = Payload(await CallAsync(oauth, reader, RecipePluginAccess.SearchProductsTool, search));
        Assert.Equal(productId, Assert.Single(ownResults.GetProperty("products").EnumerateArray()).GetProperty("id").GetGuid());
        Assert.Empty(otherResults.GetProperty("products").EnumerateArray());

        var recipe = new {
            name = "Oat crunch bowl",
            servings = 1,
            steps = new[] {
                new { description = "Pour in the bowl.", ingredients = new[] { new { productId, amount = 35 } } },
            },
        };
        Assert.False(IsToolSuccess(await CallAsync(oauth, reader, RecipePluginAccess.RecipeTool, recipe)));
        Guid recipeId = SavedId(await CallAsync(oauth, owner, RecipePluginAccess.RecipeTool, recipe));
        JsonElement saved = await browser.GetFromJsonAsync<JsonElement>($"/api/v1/recipes/{recipeId:D}");
        Assert.Equal(productId, saved.GetProperty("steps")[0].GetProperty("ingredients")[0].GetProperty("productId").GetGuid());
        Assert.Equal(140, saved.GetProperty("totalCalories").GetDouble(), precision: 5);
    }

    [RequiresDockerFact]
    public async Task DiaryPilotGatesEachCallAndUsesOwnerTotalsAndIdempotency() {
        await using WebApplicationFactory<Program> app = factory.WithWebHostBuilder(builder =>
            builder.UseSetting("RecipePlugin:EnableDiaryTools", "true"));
        using HttpClient browser = app.CreateClient(new WebApplicationFactoryClientOptions {
            AllowAutoRedirect = false,
            HandleCookies = true,
            BaseAddress = WebOrigin,
        });
        using HttpClient oauth = app.CreateClient(new WebApplicationFactoryClientOptions {
            AllowAutoRedirect = false,
            HandleCookies = false,
            BaseAddress = Origin,
        });
        await RegisterBrowserAsync(browser);
        const string diaryScopes = RecipePluginAccess.LogMealsScope + " " + RecipePluginAccess.LogWaterScope + " " + RecipePluginAccess.ReadDaySummaryScope;
        string token = (await ConnectAsync(browser, oauth, diaryScopes)).GetProperty("access_token").GetString()!;

        const string timestamp = "2026-07-28T00:15:00+04:00";
        var date = new { date = "2026-07-27" };
        var drink = new { operationId = Guid.NewGuid(), timestamp, amountMl = 250 };
        var meal = new {
            operationId = Guid.NewGuid(),
            timestamp,
            mealType = "Snack",
            estimatedItems = new[] {
                new { name = "Apple", amount = 150, unit = "g", caloriesKcal = 78, proteinG = 0.4, fatG = 0.3, carbsG = 20, fiberG = 3, alcoholG = 0 },
            },
        };
        Assert.False(IsToolSuccess(await CallAsync(oauth, token, RecipePluginAccess.LogWaterTool, drink)));
        Assert.False(IsToolSuccess(await CallAsync(oauth, token, RecipePluginAccess.GetDaySummaryTool, date)));
        browser.DefaultRequestHeaders.Add("X-Requested-With", "XMLHttpRequest");
        await browser.GrantHealthTrackingConsentAsync();
        Assert.False(IsToolSuccess(await CallAsync(oauth, token, RecipePluginAccess.LogMealTool, meal)));

        using HttpResponseMessage ai = await browser.PutAsJsonAsync("/api/v1/users/privacy", new {
            Purpose = PrivacyConsentPurpose.AiProcessing,
            Granted = true,
            NoticeVersion = PrivacyNoticeVersions.Current,
        });
        Assert.Equal(HttpStatusCode.NoContent, ai.StatusCode);
        Guid mealId = Payload(await CallAsync(oauth, token, RecipePluginAccess.LogMealTool, meal)).GetProperty("id").GetGuid();
        Assert.Equal(mealId, Payload(await CallAsync(oauth, token, RecipePluginAccess.LogMealTool, meal)).GetProperty("id").GetGuid());
        Guid waterId = Payload(await CallAsync(oauth, token, RecipePluginAccess.LogWaterTool, drink)).GetProperty("id").GetGuid();
        Assert.Equal(waterId, Payload(await CallAsync(oauth, token, RecipePluginAccess.LogWaterTool, drink)).GetProperty("id").GetGuid());
        Assert.NotEqual(waterId, SavedId(await CallAsync(oauth, token, RecipePluginAccess.LogWaterTool,
            new { operationId = Guid.NewGuid(), drink.timestamp, drink.amountMl })));

        JsonElement totals = Payload(await CallAsync(oauth, token, RecipePluginAccess.GetDaySummaryTool, date));
        Assert.Equal(78, totals.GetProperty("caloriesKcal").GetDouble(), precision: 5);
        Assert.Equal(500, totals.GetProperty("waterMl").GetInt32());
        Assert.Equal(JsonValueKind.Null, totals.GetProperty("calorieGoalKcal").ValueKind);
        Assert.False(totals.TryGetProperty("weight", out _));

        using HttpResponseMessage revoked = await browser.PutAsJsonAsync("/api/v1/users/privacy", new {
            Purpose = PrivacyConsentPurpose.HealthTracking,
            Granted = false,
            NoticeVersion = PrivacyNoticeVersions.Current,
        });
        Assert.Equal(HttpStatusCode.NoContent, revoked.StatusCode);
        Assert.False(IsToolSuccess(await CallAsync(oauth, token, RecipePluginAccess.GetDaySummaryTool, date)));
    }
}
