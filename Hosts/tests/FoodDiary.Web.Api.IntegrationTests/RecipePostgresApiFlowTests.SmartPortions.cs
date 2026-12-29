using System.Net;
using System.Text.Json;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePostgresApiFlowTests {
    [RequiresDockerFact]
    public async Task SmartPortions_RejectsStaleYieldThenLogsTheRefreshedPortionAndKeepsItsSnapshotAsync() {
        using HttpClient publisher = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(publisher, await RegisterAndGetBrowserSessionAsync(publisher));
        using HttpClient reader = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(reader, await RegisterAndGetBrowserSessionAsync(reader));

        Guid productId = (await CreateIngredientProductAsync(publisher)).Id;
        string name = $"Grain bowl {Guid.NewGuid():N}";
        Guid recipeId = await CreateRecipeAsync(publisher, productId, name);
        string recipePath = $"/api/v1/recipes/{recipeId}";
        var ingredient = new { productId, amount = 200, publicName = "Grain", publicUnit = "g" };
        var steps = new[] { new { description = "Cook", ingredients = new[] { ingredient } } };
        using HttpResponseMessage published = await publisher.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(publisher, recipePath),
            new { visibility = "Public", servings = 4, calculateNutritionAutomatically = true, steps });
        await AssertStatusCodeAsync(HttpStatusCode.OK, published);

        var criteria = new {
            search = name,
            smartPortions = true,
            snackCalories = 60,
            remainingCalories = 165,
            remainingProtein = 7,
            remainingFat = 4,
            remainingCarbs = 24,
        };
        using HttpResponseMessage before = await reader.PostAsJsonAsync("/api/v1/recipes/public/search", criteria);
        await AssertStatusCodeAsync(HttpStatusCode.OK, before);
        JsonElement oldCard = Assert.Single((await before.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").EnumerateArray());
        var previous = new {
            recipeId,
            amount = oldCard.GetProperty("recommendedPortions").GetDouble(),
            expectedRecipeRevision = oldCard.GetProperty("servingRevision").GetString(),
        };
        Assert.Equal(1.5, previous.amount);
        using HttpResponseMessage edited = await publisher.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(publisher, recipePath),
            new { servings = 2, calculateNutritionAutomatically = true, steps });
        await AssertStatusCodeAsync(HttpStatusCode.OK, edited);
        using HttpResponseMessage stale = await reader.PostAsJsonAsync("/api/v1/meals", MealWith(previous));
        await AssertStatusCodeAsync(HttpStatusCode.Conflict, stale);
        Assert.Equal("Recipe.ServingConflict", (await stale.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());

        // Each serving is now 200 kcal, 10 g protein, 5 g fat and 30 g carbs. Only ¾ meets the protein goal within 165 kcal.
        using HttpResponseMessage search = await reader.PostAsJsonAsync("/api/v1/recipes/public/search", criteria);
        await AssertStatusCodeAsync(HttpStatusCode.OK, search);
        JsonElement catalog = await search.Content.ReadFromJsonAsync<JsonElement>();
        JsonElement card = Assert.Single(catalog.GetProperty("data").EnumerateArray());
        double amount = card.GetProperty("recommendedPortions").GetDouble();
        string? expectedRecipeRevision = card.GetProperty("servingRevision").GetString();
        Assert.Multiple(
            () => Assert.Equal(recipeId, card.GetProperty("id").GetGuid()),
            () => Assert.Equal(0.75, amount),
            () => Assert.Equal(0.25, card.GetProperty("alternatePortions").GetDouble()),
            () => Assert.Equal("protein", card.GetProperty("portionGroup").GetString()),
            () => Assert.False(string.IsNullOrWhiteSpace(expectedRecipeRevision)),
            () => Assert.NotEqual(previous.expectedRecipeRevision, expectedRecipeRevision, StringComparer.Ordinal),
            () => Assert.Equal(JsonValueKind.Null, card["steps"][0]["ingredients"][0].GetProperty("productId").ValueKind));

        var line = new { recipeId, amount, expectedRecipeRevision };
        JsonElement saved = await PostMeasuredMealAsync(reader, line);
        string mealPath = $"/api/v1/meals/{saved.GetProperty("id").GetGuid()}";
        AssertLoggedPortion(saved);
        AssertLoggedPortion(await reader.GetFromJsonAsync<JsonElement>(mealPath));

        // The same public card stays redacted for the publisher, whose diary can see the ingredient mass.
        using HttpResponseMessage ownSearch = await publisher.PostAsJsonAsync("/api/v1/recipes/public/search", criteria);
        await AssertStatusCodeAsync(HttpStatusCode.OK, ownSearch);
        JsonElement ownCard = Assert.Single((await ownSearch.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("data").EnumerateArray());
        Assert.Equal(JsonValueKind.Null, ownCard["steps"][0]["ingredients"][0].GetProperty("productId").ValueKind);
        AssertLoggedPortion(await PostMeasuredMealAsync(publisher, new {
            recipeId,
            amount,
            expectedRecipeRevision = ownCard.GetProperty("servingRevision").GetString(),
        }));

        // Once logged, the recipe cannot be changed underneath an existing meal.
        using HttpResponseMessage locked = await publisher.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(publisher, recipePath),
            new { servings = 4, calculateNutritionAutomatically = true, steps });
        await AssertStatusCodeAsync(HttpStatusCode.BadRequest, locked);
        Assert.True((await locked.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("errors").TryGetProperty("recipeId", out _));
        AssertLoggedPortion(await reader.GetFromJsonAsync<JsonElement>(mealPath));

        void AssertLoggedPortion(JsonElement meal) {
            JsonElement item = Assert.Single(meal.GetProperty("items").EnumerateArray());
            Assert.Multiple(
                () => Assert.Equal(recipeId, item.GetProperty("recipeId").GetGuid()),
                () => Assert.Equal(0.75, item.GetProperty("amount").GetDouble()),
                () => Assert.Equal(200, item.GetProperty("recipeTotalCalories").GetDouble() / item.GetProperty("recipeServings").GetInt32()),
                () => Assert.Equal(150, meal.GetProperty("totalCalories").GetDouble()),
                () => Assert.Equal(7.5, meal.GetProperty("totalProteins").GetDouble()),
                () => Assert.Equal(3.75, meal.GetProperty("totalFats").GetDouble()),
                () => Assert.Equal(22.5, meal.GetProperty("totalCarbs").GetDouble()));
        }
    }
}
