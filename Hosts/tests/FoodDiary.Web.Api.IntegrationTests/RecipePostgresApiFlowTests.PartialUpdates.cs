using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePostgresApiFlowTests {
    [RequiresDockerFact]
    public async Task OneHundredthChange_MatchesFreshRecipeInNestedAndDirectMealsAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/v1/products", new {
            name = "Syrup",
            productType = "Other",
            baseUnit = "G",
            baseAmount = 100,
            defaultPortionAmount = 100,
            caloriesPerBase = 100,
            proteinsPerBase = 0,
            fatsPerBase = 0,
            carbsPerBase = 25,
            fiberPerBase = 0,
            alcoholPerBase = 0,
            visibility = "Private",
        });
        await AssertStatusCodeAsync(HttpStatusCode.Created, created);
        Guid productId = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        Guid edited = await CreateSingleIngredientRecipeAsync(client, "Edited", new { productId, amount = 0.01 });
        Guid fresh = await CreateSingleIngredientRecipeAsync(client, "Fresh", new { productId, amount = 0.02 });
        using HttpResponseMessage edit = await client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(client, $"/api/v1/recipes/{edited}"), new {
            calculateNutritionAutomatically = true,
            steps = new[] { new { description = "Mix", ingredients = new[] { new { productId, amount = 0.02 } } } },
        });
        await AssertStatusCodeAsync(HttpStatusCode.OK, edit);

        foreach (Guid child in new[] { edited, fresh }) {
            JsonElement recipe = await client.GetFromJsonAsync<JsonElement>($"/api/v1/recipes/{child}");
            Assert.Equal(0.02, recipe.GetProperty("totalCalories").GetDouble());
            Assert.Equal(0.01, recipe.GetProperty("totalCarbs").GetDouble());
            Guid parent = await CreateSingleIngredientRecipeAsync(client, "Nested " + recipe.GetProperty("name").GetString(),
                new { nestedRecipeId = child, amount = 100, expectedRecipeRevision = recipe.GetProperty("servingRevision").GetString() });
            JsonElement nested = await client.GetFromJsonAsync<JsonElement>($"/api/v1/recipes/{parent}");
            using HttpResponseMessage meal = await client.PostAsJsonAsync("/api/v1/meals", new CreateMealHttpRequest(
                DateTime.UtcNow.Date, "Breakfast", Comment: null, ImageUrl: null, ImageAssetId: null,
                [new MealItemHttpRequest(ProductId: null, child, 100) { ExpectedRecipeRevision = recipe.GetProperty("servingRevision").GetString() }]));
            await AssertStatusCodeAsync(HttpStatusCode.Created, meal);
            Guid mealId = (await meal.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
            JsonElement direct = await client.GetFromJsonAsync<JsonElement>($"/api/v1/meals/{mealId}");
            Assert.All(new[] { nested, direct }, scaled => Assert.Multiple(
                () => Assert.Equal(2, scaled.GetProperty("totalCalories").GetDouble()),
                () => Assert.Equal(1, scaled.GetProperty("totalCarbs").GetDouble())));
        }
    }

    [RequiresDockerFact]
    public async Task RecipePatch_DistinguishesOmittedConfirmationFromRevocationAndLanguageChangeAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        Guid productId = (await CreateIngredientProductAsync(client)).Id;
        Guid recipeId = await CreateSingleIngredientRecipeAsync(client, "Confirmed", new { productId, amount = 100 });
        string route = $"/api/v1/recipes/{recipeId}";
        var steps = new[] { new { description = "Mix", ingredients = new[] { new { productId, amount = 150 } } } };

        async Task VerifyAsync(object body, string expectedLanguage, bool expectedConfirmation) {
            using HttpResponseMessage edit = await client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(client, route), body);
            await AssertStatusCodeAsync(HttpStatusCode.OK, edit);
            JsonElement response = await edit.Content.ReadFromJsonAsync<JsonElement>();
            JsonElement saved = await client.GetFromJsonAsync<JsonElement>(route);
            Assert.All(new[] { response, saved }, recipe => Assert.Multiple(
                () => Assert.Equal(300, recipe.GetProperty("totalCalories").GetDouble()),
                () => Assert.Equal(expectedLanguage, recipe.GetProperty("language").GetString()),
                () => Assert.Equal(expectedConfirmation, recipe.GetProperty("languageConfirmed").GetBoolean())));
        }

        await VerifyAsync(new { calculateNutritionAutomatically = true, steps }, "en", expectedConfirmation: true);
        await VerifyAsync(new { calculateNutritionAutomatically = true, steps, languageConfirmed = false }, "en", expectedConfirmation: false);
        await VerifyAsync(new { calculateNutritionAutomatically = true, steps, languageConfirmed = true }, "en", expectedConfirmation: true);
        await VerifyAsync(new { calculateNutritionAutomatically = true, steps, language = "ru" }, "ru", expectedConfirmation: false);
    }

    private static async Task<Guid> CreateSingleIngredientRecipeAsync(HttpClient client, string name, object ingredient) {
        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/v1/recipes", new {
            name,
            servings = 1,
            visibility = "Private",
            language = "en",
            languageConfirmed = true,
            calculateNutritionAutomatically = true,
            steps = new[] { new { description = "Mix", ingredients = new[] { ingredient } } },
        });
        await AssertStatusCodeAsync(HttpStatusCode.Created, created);
        return (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
    }
}
