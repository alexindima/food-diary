using System.Net;
using System.Text.Json;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePostgresApiFlowTests {
    [RequiresDockerFact]
    public async Task ServingRevision_RejectsStaleFirstUseInDiaryAndNestedRecipesAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        JsonElement product = await CreateMeasuredProductAsync(client, "Soup base", calories: 150);
        Guid productId = product.GetProperty("id").GetGuid();
        object Soup(int servings) => new {
            name = "Soup",
            servings,
            visibility = "Private",
            language = "en",
            languageConfirmed = true,
            calculateNutritionAutomatically = true,
            steps = new[] { new { description = "Mix", ingredients = new[] { new { productId, amount = 400 } } } },
        };

        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/v1/recipes", Soup(4));
        await AssertStatusCodeAsync(HttpStatusCode.Created, created);
        JsonElement first = await created.Content.ReadFromJsonAsync<JsonElement>();
        Guid id = first.GetProperty("id").GetGuid();
        string before = await ReadServingRevisionAsync(client, id);
        Assert.Equal(first.GetProperty("servingRevision").GetString(), before);
        Assert.Equal(150, first.GetProperty("totalCalories").GetDouble() / first.GetProperty("servings").GetInt32());
        string path = $"/api/v1/recipes/{id}";
        using HttpResponseMessage changed = await client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(client, path), Soup(1));
        await AssertStatusCodeAsync(HttpStatusCode.OK, changed);
        string current = await ReadServingRevisionAsync(client, id);
        Assert.NotEqual(before, current, StringComparer.Ordinal);

        foreach (string? expectedRecipeRevision in new string?[] { null, before }) {
            using HttpResponseMessage meal = await client.PostAsJsonAsync("/api/v1/meals",
                MealWith(new { recipeId = id, amount = 1, expectedRecipeRevision }));
            using HttpResponseMessage nested = await client.PostAsJsonAsync("/api/v1/recipes",
                RecipeWith(new { nestedRecipeId = id, amount = 1, expectedRecipeRevision }));
            foreach (HttpResponseMessage result in new[] { meal, nested }) {
                await AssertStatusCodeAsync(HttpStatusCode.Conflict, result);
                JsonElement json = await result.Content.ReadFromJsonAsync<JsonElement>();
                Assert.Equal("Recipe.ServingConflict", json.GetProperty("error").GetString());
            }
        }

        Guid parentId = await CreateSingleIngredientRecipeAsync(client, "New parent",
            new { nestedRecipeId = id, amount = 1, expectedRecipeRevision = current });
        JsonElement parent = await client.GetFromJsonAsync<JsonElement>($"/api/v1/recipes/{parentId}");
        Assert.Equal(600, parent.GetProperty("totalCalories").GetDouble());
        Assert.Equal(current, parent.GetProperty("steps")[0].GetProperty("ingredients")[0].GetProperty("nestedRecipeRevision").GetString());
        JsonElement saved = await PostMeasuredMealAsync(client, new { recipeId = id, amount = 1, expectedRecipeRevision = current });
        Assert.Equal(600, saved.GetProperty("totalCalories").GetDouble());
    }

    [RequiresDockerFact]
    public async Task ServingRevision_RejectsStaleGramsEvenWhenAllNutrientsAndYieldAreUnchangedAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        Guid baseId = (await CreateMeasuredProductAsync(client, "Stock", calories: 150)).GetProperty("id").GetGuid();
        Guid waterId = (await CreateMeasuredProductAsync(client, "Water", calories: 0)).GetProperty("id").GetGuid();
        object Soup(params object[] ingredients) => new {
            name = "Broth",
            servings = 4,
            visibility = "Private",
            language = "en",
            languageConfirmed = true,
            calculateNutritionAutomatically = true,
            steps = new[] { new { description = "Mix", ingredients } },
        };

        var stock = new { productId = baseId, amount = 400 };
        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/v1/recipes", Soup(stock));
        await AssertStatusCodeAsync(HttpStatusCode.Created, created);
        JsonElement original = await created.Content.ReadFromJsonAsync<JsonElement>();
        Guid id = original.GetProperty("id").GetGuid();
        string before = await ReadServingRevisionAsync(client, id);
        Assert.Equal(original.GetProperty("servingRevision").GetString(), before);
        string path = $"/api/v1/recipes/{id}";
        using HttpResponseMessage changed = await client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(client, path),
            Soup(stock, new { productId = waterId, amount = 400 }));
        await AssertStatusCodeAsync(HttpStatusCode.OK, changed);
        JsonElement diluted = await changed.Content.ReadFromJsonAsync<JsonElement>();
        string after = await ReadServingRevisionAsync(client, id);
        Assert.Equal(diluted.GetProperty("servingRevision").GetString(), after);
        Assert.Equal(600, diluted.GetProperty("totalCalories").GetDouble());
        Assert.Equal(4, diluted.GetProperty("servings").GetInt32());
        Assert.NotEqual(before, after, StringComparer.Ordinal);

        using HttpResponseMessage oldMeal = await client.PostAsJsonAsync("/api/v1/meals",
            MealWith(new { recipeId = id, amount = 1, expectedRecipeRevision = before }));
        using HttpResponseMessage oldParent = await client.PostAsJsonAsync("/api/v1/recipes",
            RecipeWith(new { nestedRecipeId = id, amount = 1, expectedRecipeRevision = before }));
        foreach (HttpResponseMessage stale in new[] { oldMeal, oldParent }) {
            await AssertStatusCodeAsync(HttpStatusCode.Conflict, stale);
            Assert.Equal("Recipe.ServingConflict", (await stale.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        }

        // A 100 g bowl is now half of a 200 g serving. Both consumers must use the new basis.
        JsonElement meal = await PostMeasuredMealAsync(client, new { recipeId = id, amount = 0.5, expectedRecipeRevision = after });
        Assert.Equal(75, meal.GetProperty("totalCalories").GetDouble());
        using HttpResponseMessage parent = await client.PostAsJsonAsync("/api/v1/recipes",
            RecipeWith(new { nestedRecipeId = id, amount = 0.5, expectedRecipeRevision = after }));
        await AssertStatusCodeAsync(HttpStatusCode.Created, parent);
        JsonElement saved = await parent.Content.ReadFromJsonAsync<JsonElement>();
        JsonElement read = await client.GetFromJsonAsync<JsonElement>($"/api/v1/recipes/{saved.GetProperty("id").GetGuid()}");
        foreach (JsonElement model in new[] { saved, read }) {
            Assert.Equal(75, model.GetProperty("totalCalories").GetDouble());
            Assert.Equal(after, model.GetProperty("steps")[0].GetProperty("ingredients")[0].GetProperty("nestedRecipeRevision").GetString());
        }
    }

    [RequiresDockerFact]
    public async Task MealPatch_RescalesPersistedServingWithoutReplacingItsSourceAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        JsonElement product = await CreateMeasuredProductAsync(client, "Sauce", calories: 150);
        Guid productId = product.GetProperty("id").GetGuid();
        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/v1/recipes", new {
            name = "Soup",
            servings = 4,
            visibility = "Private",
            language = "en",
            languageConfirmed = true,
            calculateNutritionAutomatically = true,
            steps = new[] { new { description = "Mix", ingredients = new[] { new { productId, amount = 400 } } } },
        });
        await AssertStatusCodeAsync(HttpStatusCode.Created, created);
        JsonElement recipe = await created.Content.ReadFromJsonAsync<JsonElement>();
        Guid recipeId = recipe.GetProperty("id").GetGuid();
        JsonElement saved = await PostMeasuredMealAsync(client, new {
            recipeId,
            amount = 1,
            expectedRecipeRevision = recipe.GetProperty("servingRevision").GetString(),
        });
        string route = $"/api/v1/meals/{saved.GetProperty("id").GetGuid()}";
        JsonElement stored = await client.GetFromJsonAsync<JsonElement>(route);
        JsonElement line = stored.GetProperty("items")[0];
        using HttpResponseMessage edited = await client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(client, route),
            MealWith(new { recipeId, amount = 2, expectedRecipeRevision = line.GetProperty("recipeServingRevision").GetString() }));
        await AssertStatusCodeAsync(HttpStatusCode.OK, edited);
        JsonElement after = await client.GetFromJsonAsync<JsonElement>(route);
        Assert.Equal(300, after.GetProperty("totalCalories").GetDouble());
        Assert.Equal(line.GetProperty("id").GetGuid(), after.GetProperty("items")[0].GetProperty("id").GetGuid());
    }

    [RequiresDockerFact]
    public async Task MealPatch_OmissionPreservesFieldsAndExplicitValuesClearAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        JsonElement product = await CreateMeasuredProductAsync(client, "Dinner", calories: 150);
        Guid productId = product.GetProperty("id").GetGuid();
        using HttpResponseMessage upload = await client.PostAsJsonAsync("/api/v1/images/upload-url",
            new { fileName = "dinner.jpg", contentType = "image/jpeg", fileSizeBytes = 4096 });
        upload.EnsureSuccessStatusCode();
        JsonElement photo = await upload.Content.ReadFromJsonAsync<JsonElement>();
        Guid imageAssetId = photo.GetProperty("assetId").GetGuid();
        using HttpResponseMessage confirm = await client.PostAsJsonAsync($"/api/v1/images/{imageAssetId}/confirm", new { });
        confirm.EnsureSuccessStatusCode();
        DateTime date = DateTime.UtcNow.Date.AddHours(18);
        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/v1/meals", new {
            date,
            mealType = "Dinner",
            imageAssetId,
            imageUrl = photo.GetProperty("fileUrl").GetString(),
            comment = "Original",
            preMealSatietyLevel = 2,
            postMealSatietyLevel = 5,
            isNutritionAutoCalculated = true,
            items = new[] { new { productId, amount = 100 } },
        });
        await AssertStatusCodeAsync(HttpStatusCode.Created, created);
        JsonElement initial = await created.Content.ReadFromJsonAsync<JsonElement>();
        string path = $"/api/v1/meals/{initial.GetProperty("id").GetGuid()}";
        using HttpResponseMessage changed = await client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(client, path),
            new { date, comment = "Edited" });
        await AssertStatusCodeAsync(HttpStatusCode.OK, changed);
        JsonElement after = await client.GetFromJsonAsync<JsonElement>(path);
        Assert.Equal(imageAssetId, after.GetProperty("imageAssetId").GetGuid());
        Assert.Equal("Edited", after.GetProperty("comment").GetString());
        Assert.Equal("Dinner", after.GetProperty("mealType").GetString());
        Assert.Equal(2, after.GetProperty("preMealSatietyLevel").GetInt32());
        Assert.Equal(5, after.GetProperty("postMealSatietyLevel").GetInt32());
        Assert.Equal(150, after.GetProperty("totalCalories").GetDouble());

        string current = await EditorRoute.ForCurrentAsync(client, path);
        using HttpResponseMessage invalid = await client.PatchAsJsonAsync(current, new {
            date,
            comment = "Failed",
            isNutritionAutoCalculated = false,
            manualCalories = 325,
            manualProteins = 10,
            manualCarbs = 40,
            manualFats = 10,
            manualFiber = 2,
            manualAlcohol = 0,
        });
        await AssertStatusCodeAsync(HttpStatusCode.BadRequest, invalid);
        Assert.Equal(current, await EditorRoute.ForCurrentAsync(client, path));
        using HttpResponseMessage cleared = await client.PatchAsJsonAsync(current,
            new {
                date,
                comment = (string?)null,
                mealType = (string?)null,
                preMealSatietyLevel = 0,
                imageUrl = (string?)null,
                imageAssetId = (Guid?)null,
            });
        await AssertStatusCodeAsync(HttpStatusCode.OK, cleared);
        JsonElement final = await client.GetFromJsonAsync<JsonElement>(path);
        Assert.Equal(JsonValueKind.Null, final.GetProperty("imageAssetId").ValueKind);
        Assert.Equal(JsonValueKind.Null, final.GetProperty("imageUrl").ValueKind);
        Assert.Equal(JsonValueKind.Null, final.GetProperty("comment").ValueKind);
        Assert.Equal(JsonValueKind.Null, final.GetProperty("mealType").ValueKind);
        Assert.Equal(0, final.GetProperty("preMealSatietyLevel").GetInt32());
        Assert.Equal(5, final.GetProperty("postMealSatietyLevel").GetInt32());
    }
}
