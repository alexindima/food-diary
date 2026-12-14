using System.Globalization;
using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePluginOAuthTests {
    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Meals.Application.Commands.CorrectMeal.CorrectMealCommand")]
    public async Task DiaryEntriesCanBeReadAndCorrectedWithoutOverwritingOtherData() {
        await using WebApplicationFactory<Program> app = factory.WithWebHostBuilder(builder =>
            builder.UseSetting("RecipePlugin:EnableDiaryTools", "true"));
        using HttpClient browser = app.CreateClient(new WebApplicationFactoryClientOptions {
            AllowAutoRedirect = false,
            HandleCookies = true,
            BaseAddress = WebOrigin,
        });
        using HttpClient other = app.CreateClient(new WebApplicationFactoryClientOptions {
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
        await RegisterBrowserAsync(other);
        const string updates = RecipePluginAccess.ReadDiaryEntriesScope + " " + RecipePluginAccess.UpdateMealsScope + " " + RecipePluginAccess.UpdateWaterScope;
        const string ownerScopes = updates + " " + RecipePluginAccess.LogMealsScope + " " + RecipePluginAccess.LogWaterScope
            + " " + RecipePluginAccess.CreateProductsScope + " " + RecipePluginAccess.ReadDaySummaryScope;
        string owner = (await ConnectAsync(browser, oauth, ownerScopes)).GetProperty("access_token").GetString()!;
        string readOnly = (await ConnectAsync(browser, oauth, RecipePluginAccess.ReadDiaryEntriesScope)).GetProperty("access_token").GetString()!;
        string otherOwner = (await ConnectAsync(other, oauth, updates)).GetProperty("access_token").GetString()!;

        var day = new { date = "2026-07-28" };
        Assert.False(IsToolSuccess(await CallAsync(oauth, readOnly, RecipePluginAccess.ListDiaryEntriesTool, day)));
        browser.DefaultRequestHeaders.Add("X-Requested-With", "XMLHttpRequest");
        other.DefaultRequestHeaders.Add("X-Requested-With", "XMLHttpRequest");
        await browser.GrantHealthTrackingConsentAsync();
        await other.GrantHealthTrackingConsentAsync();
        using HttpResponseMessage profile = await browser.PatchAsJsonAsync("/api/v1/users/info", new { timeZoneId = "Asia/Tbilisi" });
        Assert.Equal(HttpStatusCode.OK, profile.StatusCode);
        await SetDiaryAiConsentAsync(browser, granted: true);

        const string time = "2026-07-28T00:00:00+04:00";
        Guid productId = SavedId(await CallAsync(oauth, owner, RecipePluginAccess.CreateProductTool, new {
            name = "Diary correction test oats",
            productType = "Grain",
            unit = "g",
            baseAmount = 100,
            defaultPortionAmount = 100,
            nutrition = new { caloriesKcal = 200, proteinG = 10, fatG = 2, carbsG = 34, fiberG = 6, alcoholG = 0 },
        }));
        Guid mealId = SavedId(await CallAsync(oauth, owner, RecipePluginAccess.LogMealTool, new {
            operationId = Guid.NewGuid(),
            timestamp = time,
            mealType = "Snack",
            savedItems = new[] { new { productId, amount = 100 } },
            estimatedItems = new[] {
                new { name = "Test fruit", amount = 100, unit = "g", caloriesKcal = 80, proteinG = 1, fatG = 0, carbsG = 19, fiberG = 2, alcoholG = 0 },
            },
        }));
        Guid waterId = SavedId(await CallAsync(oauth, owner, RecipePluginAccess.LogWaterTool, new {
            operationId = Guid.NewGuid(),
            timestamp = time,
            amountMl = 300,
        }));
        _ = SavedId(await CallAsync(oauth, owner, RecipePluginAccess.LogWaterTool, new {
            operationId = Guid.NewGuid(),
            timestamp = "2026-07-27T23:59:59+04:00",
            amountMl = 150,
        }));
        _ = SavedId(await CallAsync(oauth, owner, RecipePluginAccess.LogWaterTool, new {
            operationId = Guid.NewGuid(),
            timestamp = "2026-07-29T00:00:00+04:00",
            amountMl = 500,
        }));

        JsonElement empty = Payload(await CallAsync(oauth, otherOwner, RecipePluginAccess.ListDiaryEntriesTool, day));
        Assert.Empty(empty.GetProperty("meals").EnumerateArray());
        Assert.Empty(empty.GetProperty("water").EnumerateArray());
        JsonElement diary = Payload(await CallAsync(oauth, readOnly, RecipePluginAccess.ListDiaryEntriesTool, day));
        Assert.Equal("Asia/Tbilisi", diary.GetProperty("timeZone").GetString());
        JsonElement meal = Assert.Single(diary.GetProperty("meals").EnumerateArray());
        JsonElement water = Assert.Single(diary.GetProperty("water").EnumerateArray());
        Assert.Equal(mealId, meal.GetProperty("id").GetGuid());
        Assert.Equal(waterId, water.GetProperty("id").GetGuid());
        Assert.Equal(280, meal.GetProperty("caloriesKcal").GetDouble(), precision: 5);
        Guid savedItem = Assert.Single(meal.GetProperty("items").EnumerateArray(), item => item.GetProperty("kind").GetString() is "saved")
            .GetProperty("id").GetGuid();
        Guid estimate = Assert.Single(meal.GetProperty("items").EnumerateArray(), item => item.GetProperty("kind").GetString() is "estimate")
            .GetProperty("id").GetGuid();

        var mealEdit = new {
            mealId,
            expectedTimestamp = meal.GetProperty("timestamp").GetString(),
            expectedMealType = "Snack",
            portion = new { itemId = savedItem, expectedAmount = 100, amount = 50, isEstimate = false },
        };
        var waterEdit = new {
            entryId = waterId,
            expectedTimestamp = water.GetProperty("timestamp").GetString(),
            expectedAmountMl = 300,
            amountMl = 200,
        };
        Assert.False(IsToolSuccess(await CallAsync(oauth, readOnly, RecipePluginAccess.CorrectMealTool, mealEdit)));
        Assert.False(IsToolSuccess(await CallAsync(oauth, readOnly, RecipePluginAccess.CorrectWaterTool, waterEdit)));
        Assert.False(IsToolSuccess(await CallAsync(oauth, otherOwner, RecipePluginAccess.CorrectMealTool, mealEdit)));
        Assert.False(IsToolSuccess(await CallAsync(oauth, otherOwner, RecipePluginAccess.CorrectWaterTool, waterEdit)));

        JsonElement saved = Payload(await CallAsync(oauth, owner, RecipePluginAccess.CorrectMealTool, mealEdit));
        Assert.Equal(180, saved.GetProperty("caloriesKcal").GetDouble(), precision: 5);
        Assert.Equal(200, Payload(await CallAsync(oauth, owner, RecipePluginAccess.CorrectWaterTool, waterEdit)).GetProperty("amountMl").GetInt32());
        Assert.False(IsToolSuccess(await CallAsync(oauth, owner, RecipePluginAccess.CorrectMealTool, mealEdit)));
        Assert.False(IsToolSuccess(await CallAsync(oauth, owner, RecipePluginAccess.CorrectWaterTool, waterEdit)));

        async Task<long> ReadEvaluationRevisionAsync() {
            await using AsyncServiceScope scope = app.Services.CreateAsyncScope();
            FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            return await db.Database.SqlQuery<long>($"""
                SELECT o."Revision" AS "Value" FROM "AchievementEvaluationOutbox" o
                JOIN "Meals" m ON m."UserId" = o."UserId" WHERE m."Id" = {mealId}
                """).SingleAsync();
        }

        long previousRevision = await ReadEvaluationRevisionAsync();
        var estimateEdit = new {
            mealId,
            mealEdit.expectedTimestamp,
            mealEdit.expectedMealType,
            timestamp = "2026-07-28T00:15:00+04:00",
            mealType = "Breakfast",
            portion = new { itemId = estimate, expectedAmount = 100, amount = 50, isEstimate = true },
        };
        await SetDiaryAiConsentAsync(browser, granted: false);
        Assert.False(IsToolSuccess(await CallAsync(oauth, owner, RecipePluginAccess.CorrectMealTool, estimateEdit)));
        Assert.Equal(previousRevision, await ReadEvaluationRevisionAsync());
        await SetDiaryAiConsentAsync(browser, granted: true);
        JsonElement corrected = Payload(await CallAsync(oauth, owner, RecipePluginAccess.CorrectMealTool, estimateEdit));
        Assert.Equal(previousRevision + 1, await ReadEvaluationRevisionAsync());
        Assert.Equal(140, corrected.GetProperty("caloriesKcal").GetDouble(), precision: 5);

        JsonElement again = Payload(await CallAsync(oauth, readOnly, RecipePluginAccess.ListDiaryEntriesTool, day));
        JsonElement finalMeal = Assert.Single(again.GetProperty("meals").EnumerateArray());
        Assert.Equal(mealId, finalMeal.GetProperty("id").GetGuid());
        Assert.Equal("Breakfast", finalMeal.GetProperty("mealType").GetString());
        Assert.Equal(DateTimeOffset.Parse("2026-07-28T00:15:00+04:00", CultureInfo.InvariantCulture),
            finalMeal.GetProperty("timestamp").GetDateTimeOffset());
        Assert.Equal(new[] { estimate, savedItem }.Order(),
            finalMeal.GetProperty("items").EnumerateArray().Select(item => item.GetProperty("id").GetGuid()).Order());
        JsonElement summary = Payload(await CallAsync(oauth, owner, RecipePluginAccess.GetDaySummaryTool, day));
        Assert.Equal(140, summary.GetProperty("caloriesKcal").GetDouble(), precision: 5);
        Assert.Equal(200, summary.GetProperty("waterMl").GetInt32());
    }

    private static async Task SetDiaryAiConsentAsync(HttpClient browser, bool granted) {
        using HttpResponseMessage response = await browser.PutAsJsonAsync("/api/v1/users/privacy", new {
            Purpose = PrivacyConsentPurpose.AiProcessing,
            Granted = granted,
            NoticeVersion = PrivacyNoticeVersions.Current,
        });
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }
}
