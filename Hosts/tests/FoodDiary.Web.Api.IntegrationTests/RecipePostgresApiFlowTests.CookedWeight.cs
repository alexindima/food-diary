using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePostgresApiFlowTests {
    [RequiresDockerFact]
    public async Task CookedWeight_PersistsAcrossPatchesAndClearRestoresIngredientMassAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        Guid productId = (await CreateMeasuredProductAsync(client, "Rice", calories: 150)).GetProperty("id").GetGuid();
        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/v1/recipes", new {
            name = "Boiled rice",
            servings = 4,
            cookedWeightGrams = 875.5,
            visibility = "Private",
            calculateNutritionAutomatically = true,
            steps = new[] { new { description = "Boil", ingredients = new[] { new { productId, amount = 400 } } } },
        });
        await AssertStatusCodeAsync(HttpStatusCode.Created, created);
        JsonElement first = await created.Content.ReadFromJsonAsync<JsonElement>();
        Guid id = first.GetProperty("id").GetGuid();
        string path = $"/api/v1/recipes/{id}";

        string Revision(double grams) => RecipeServingRevision.Create(id, 4, 600, 0, 0, 0, 0, 0, unknownNutrients: default, grams);

        async Task AssertSavedAsync(JsonElement response, double? cookedWeight) {
            JsonElement detail = await client.GetFromJsonAsync<JsonElement>(path);
            JsonElement overview = await ReadOverviewRecipeAsync(client, id);
            Assert.All(new[] { response, detail, overview }, recipe => Assert.Multiple(
                () => Assert.Equal(cookedWeight, recipe.GetProperty("cookedWeightGrams").Deserialize<double?>()),
                () => Assert.Equal(Revision(cookedWeight ?? 400), recipe.GetProperty("servingRevision").GetString()),
                () => Assert.Equal(600, recipe.GetProperty("totalCalories").GetDouble())));
            Assert.Equal(response.GetProperty("revision").GetString(), detail.GetProperty("revision").GetString());
        }

        await AssertSavedAsync(first, 875.5);
        string original = await EditorRoute.ForCurrentAsync(client, path);
        using HttpResponseMessage changed = await client.PatchAsJsonAsync(original,
            new { calculateNutritionAutomatically = true, cookedWeightGrams = 800 });
        await AssertStatusCodeAsync(HttpStatusCode.OK, changed);
        await AssertSavedAsync(await changed.Content.ReadFromJsonAsync<JsonElement>(), 800);
        using HttpResponseMessage stale = await client.PatchAsJsonAsync(original,
            new { calculateNutritionAutomatically = true, clearCookedWeightGrams = true });
        await AssertStatusCodeAsync(HttpStatusCode.Conflict, stale);

        using HttpResponseMessage omitted = await client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(client, path),
            new { calculateNutritionAutomatically = true, name = "Rice for dinner" });
        await AssertStatusCodeAsync(HttpStatusCode.OK, omitted);
        await AssertSavedAsync(await omitted.Content.ReadFromJsonAsync<JsonElement>(), 800);

        using HttpResponseMessage cleared = await client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(client, path),
            new { calculateNutritionAutomatically = true, clearCookedWeightGrams = true });
        await AssertStatusCodeAsync(HttpStatusCode.OK, cleared);
        await AssertSavedAsync(await cleared.Content.ReadFromJsonAsync<JsonElement>(), cookedWeight: null);

        using HttpResponseMessage staleMeal = await client.PostAsJsonAsync("/api/v1/meals",
            MealWith(new { recipeId = id, amount = 1, expectedRecipeRevision = Revision(800) }));
        await AssertStatusCodeAsync(HttpStatusCode.Conflict, staleMeal);
        JsonElement meal = await PostMeasuredMealAsync(client, new { recipeId = id, amount = 1, expectedRecipeRevision = Revision(400) });
        Assert.Equal(150, meal.GetProperty("totalCalories").GetDouble());
    }

    [RequiresDockerFact]
    public async Task IngredientGroup_IsPrivateUntilInstructionsAreSuppliedAndKeepsCookedWeightAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        Guid productId = (await CreateMeasuredProductAsync(client, "Oats", calories: 300)).GetProperty("id").GetGuid();
        var ingredients = new[] { new { productId, amount = 100 } };
        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/v1/recipes", new {
            name = "Porridge",
            servings = 2,
            cookedWeightGrams = 350,
            visibility = "Private",
            language = "en",
            languageConfirmed = true,
            calculateNutritionAutomatically = true,
            steps = new[] { new { description = "", ingredients } },
        });
        await AssertStatusCodeAsync(HttpStatusCode.Created, created);
        JsonElement first = await created.Content.ReadFromJsonAsync<JsonElement>();
        Guid id = first.GetProperty("id").GetGuid();
        string path = $"/api/v1/recipes/{id}";
        string revision = await EditorRoute.ForCurrentAsync(client, path);
        using HttpResponseMessage rejected = await client.PatchAsJsonAsync(revision,
            new { visibility = "Public", calculateNutritionAutomatically = true });
        await AssertStatusCodeAsync(HttpStatusCode.BadRequest, rejected);
        using HttpResponseMessage duplicate = await client.PostAsJsonAsync($"{path}/duplicate", new { });
        await AssertStatusCodeAsync(HttpStatusCode.OK, duplicate);
        JsonElement copy = await duplicate.Content.ReadFromJsonAsync<JsonElement>();
        JsonElement saved = await client.GetFromJsonAsync<JsonElement>(path);
        Assert.All(new[] { first, saved, copy }, recipe => {
            JsonElement group = Assert.Single(recipe.GetProperty("steps").EnumerateArray());
            JsonElement ingredient = Assert.Single(group.GetProperty("ingredients").EnumerateArray());
            Assert.Multiple(
                () => Assert.Equal(string.Empty, group.GetProperty("instruction").GetString()),
                () => Assert.Equal(productId, ingredient.GetProperty("productId").GetGuid()),
                () => Assert.Equal(350, recipe.GetProperty("cookedWeightGrams").GetDouble()),
                () => Assert.Equal(300, recipe.GetProperty("totalCalories").GetDouble()),
                () => Assert.Equal("Private", recipe.GetProperty("visibility").GetString()));
        });

        using HttpResponseMessage publish = await client.PatchAsJsonAsync(revision, new {
            visibility = "Public",
            calculateNutritionAutomatically = true,
            steps = new[] { new { description = "Cook oats", ingredients } },
        });
        await AssertStatusCodeAsync(HttpStatusCode.OK, publish);
        using HttpClient guest = factory.CreateClient();
        JsonElement published = await guest.GetFromJsonAsync<JsonElement>($"/api/v1/recipes/public/{id}");
        Assert.Multiple(
            () => Assert.Equal(350, published.GetProperty("cookedWeightGrams").GetDouble()),
            () => Assert.Equal("Cook oats", published["steps"][0]["instruction"].GetString()),
            () => Assert.Equal(first["servingRevision"].GetString(), published["servingRevision"].GetString()));
    }

    [RequiresDockerFact]
    public async Task CookedWeight_NestedManualRecipeWithoutIngredientRowsUsesMeasuredMassAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/v1/recipes", new {
            name = "Stock",
            servings = 2,
            cookedWeightGrams = 450,
            visibility = "Private",
            calculateNutritionAutomatically = false,
            manualCalories = 100,
            manualProteins = 10,
            manualCarbs = 15,
            manualFats = 0,
            manualFiber = 0,
            manualAlcohol = 0,
            steps = new[] { new { description = "Simmer", ingredients = Array.Empty<object>() } },
        });
        await AssertStatusCodeAsync(HttpStatusCode.Created, created);
        Guid id = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        string revision = await ReadServingRevisionAsync(client, id);
        Guid parent = await CreateSingleIngredientRecipeAsync(client, "Soup",
            new { nestedRecipeId = id, amount = 1, expectedRecipeRevision = revision });
        JsonElement detail = await client.GetFromJsonAsync<JsonElement>($"/api/v1/recipes/{parent}");
        JsonElement overview = await ReadOverviewRecipeAsync(client, parent);
        Assert.All(new[] { detail, overview }, recipe => Assert.Multiple(
            () => Assert.Equal(revision, recipe["steps"][0]["ingredients"][0]["nestedRecipeRevision"].GetString()),
            () => Assert.Equal(50, recipe.GetProperty("totalCalories").GetDouble())));
        JsonElement meal = await PostMeasuredMealAsync(client, new { recipeId = id, amount = 1, expectedRecipeRevision = revision });
        Assert.Equal(50, meal.GetProperty("totalCalories").GetDouble());
    }

    private static async Task<JsonElement> ReadOverviewRecipeAsync(HttpClient client, Guid id) {
        JsonElement overview = await client.GetFromJsonAsync<JsonElement>("/api/v1/recipes/overview?page=1&limit=10");
        return overview["allRecipes"]["data"].EnumerateArray().Single(item => item.GetProperty("id").GetGuid() == id);
    }
}
