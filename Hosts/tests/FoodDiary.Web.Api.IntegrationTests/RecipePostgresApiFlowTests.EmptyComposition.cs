using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePostgresApiFlowTests {
    [RequiresDockerFact]
    public async Task RemovingLastIngredient_ClearsPersistedTotalsForNewMealsAndRepeatsAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        Guid productId = (await CreateIngredientProductAsync(client)).Id;
        Guid recipeId = await CreateRecipeAsync(client, productId, "Two servings");
        string route = $"/api/v1/recipes/{recipeId}";
        JsonElement before = await client.GetFromJsonAsync<JsonElement>(route);
        // 200 g of a product with 200 kcal and 10 g protein per 100 g.
        Assert.Equal(400, before.GetProperty("totalCalories").GetDouble());
        Assert.Equal(20, before.GetProperty("totalProteins").GetDouble());

        using HttpResponseMessage patch = await client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(client, route), new {
            calculateNutritionAutomatically = true,
            steps = new[] { new { description = "Mix", ingredients = Array.Empty<object>() } },
        });
        await AssertStatusCodeAsync(HttpStatusCode.OK, patch);
        AssertEmptyComposition(await patch.Content.ReadFromJsonAsync<JsonElement>());
        AssertEmptyComposition(await client.GetFromJsonAsync<JsonElement>(route));

        DateTime yesterday = DateTime.UtcNow.Date.AddDays(-1).AddHours(8);
        using HttpResponseMessage meal = await client.PostAsJsonAsync("/api/v1/meals", new CreateMealHttpRequest(
            yesterday, "Breakfast", Comment: null, ImageUrl: null, ImageAssetId: null,
            [new MealItemHttpRequest(ProductId: null, recipeId, 1) {
                ExpectedRecipeRevision = await ReadServingRevisionAsync(client, recipeId),
            }]));
        await AssertStatusCodeAsync(HttpStatusCode.Created, meal);
        Guid mealId = (await meal.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        using HttpResponseMessage repeat = await client.PostAsJsonAsync($"/api/v1/meals/{mealId}/repeat",
            new RepeatMealHttpRequest(yesterday.AddDays(1)));
        await AssertStatusCodeAsync(HttpStatusCode.Created, repeat);

        JsonElement overview = await client.GetFromJsonAsync<JsonElement>("/api/v1/meals/overview");
        JsonElement entries = overview.GetProperty("allMeals").GetProperty("data");
        JsonElement summaries = overview.GetProperty("daySummaries");
        Assert.Equal(2, entries.GetArrayLength());
        Assert.Equal(2, summaries.GetArrayLength());
        Assert.All(entries.EnumerateArray(), entry => Assert.Multiple(
            () => Assert.Equal(0, entry.GetProperty("totalCalories").GetDouble()),
            () => Assert.Equal(0, entry.GetProperty("totalProteins").GetDouble())));
        Assert.All(summaries.EnumerateArray(), day => Assert.Equal(0, day.GetProperty("totalCalories").GetDouble()));
    }

    private static void AssertEmptyComposition(JsonElement recipe) {
        Assert.Empty(Assert.Single(recipe.GetProperty("steps").EnumerateArray()).GetProperty("ingredients").EnumerateArray());
        Assert.Equal(0, recipe.GetProperty("missingIngredientCount").GetInt32());
        foreach (string total in new[] { "totalCalories", "totalProteins", "totalFats", "totalCarbs", "totalFiber", "totalAlcohol" }) {
            Assert.Equal(JsonValueKind.Null, recipe.GetProperty(total).ValueKind);
        }
    }
}
