using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePostgresApiFlowTests {
    [RequiresDockerFact]
    public async Task ProductMeasurement_StaleFirstUseAndReplacementsConflictWhileFreshBasisSucceedsAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        JsonElement source = await CreateMeasuredProductAsync(client, "Serving", calories: 150);
        Guid id = source.GetProperty("id").GetGuid();
        int before = source.GetProperty("measurementRevision").GetInt32();
        using HttpResponseMessage changed = await client.PatchAsJsonAsync($"/api/v1/products/{id}", new {
            expectedRevision = source.GetProperty("revision").GetString(),
            baseUnit = "Pcs",
            baseAmount = 1,
            defaultPortionAmount = 1,
            caloriesPerBase = 150,
            proteinsPerBase = 0,
            fatsPerBase = 0,
            carbsPerBase = 0,
            fiberPerBase = 0,
            alcoholPerBase = 0,
        });
        await AssertStatusCodeAsync(HttpStatusCode.OK, changed);
        JsonElement current = await client.GetFromJsonAsync<JsonElement>($"/api/v1/products/{id}");
        int after = current.GetProperty("measurementRevision").GetInt32();
        Assert.Equal(before + 1, after);

        var stale = new { productId = id, amount = 250, expectedProductRevision = before, expectedProductUnit = "G" };
        var wrongUnit = new { productId = id, amount = 250, expectedProductRevision = after, expectedProductUnit = "G" };
        var fresh = new { productId = id, amount = 2, expectedProductRevision = after, expectedProductUnit = "PCS" };
        using HttpResponseMessage staleMeal = await client.PostAsJsonAsync("/api/v1/meals", MealWith(stale));
        await AssertMeasurementConflictAsync(staleMeal);
        using HttpResponseMessage staleRecipe = await client.PostAsJsonAsync("/api/v1/recipes", RecipeWith(stale));
        await AssertMeasurementConflictAsync(staleRecipe);
        using HttpResponseMessage wrongUnitMeal = await client.PostAsJsonAsync("/api/v1/meals", MealWith(wrongUnit));
        await AssertMeasurementConflictAsync(wrongUnitMeal);
        using HttpResponseMessage legacy = await client.PostAsJsonAsync("/api/v1/meals", MealWith(new { productId = id, amount = 250 }));
        await AssertMeasurementConflictAsync(legacy);

        Guid recipeId = await CreateSingleIngredientRecipeAsync(client, "Fresh serving", fresh);
        string recipePath = $"/api/v1/recipes/{recipeId}";
        JsonElement recipe = await client.GetFromJsonAsync<JsonElement>(recipePath);
        Assert.Equal(300, recipe.GetProperty("totalCalories").GetDouble());
        Assert.Equal(after, recipe.GetProperty("steps")[0].GetProperty("ingredients")[0].GetProperty("productMeasurementRevision").GetInt32());
        using HttpResponseMessage replaceRecipe = await client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(client, recipePath), RecipeWith(stale));
        await AssertMeasurementConflictAsync(replaceRecipe);

        JsonElement meal = await PostMeasuredMealAsync(client, fresh);
        Assert.Equal(after, meal.GetProperty("items")[0].GetProperty("productMeasurementRevision").GetInt32());
        string mealPath = $"/api/v1/meals/{meal.GetProperty("id").GetGuid()}";
        using HttpResponseMessage replaceMeal = await client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(client, mealPath), MealWith(stale));
        await AssertMeasurementConflictAsync(replaceMeal);
        Assert.Equal(300, (await client.GetFromJsonAsync<JsonElement>(mealPath)).GetProperty("totalCalories").GetDouble());
    }

    [RequiresDockerFact]
    public async Task ProductCompleteness_PropagatesPerFieldAcrossNestedRecipesMealsAndRepeatAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        JsonElement partial = await CreateMeasuredProductAsync(client, "Unknown fiber", calories: 150, ["fiberPerBase"]);
        JsonElement measured = await CreateMeasuredProductAsync(client, "Measured zero", calories: 0);
        var item = new { productId = partial.GetProperty("id").GetGuid(), amount = 100 };
        var zero = new { productId = measured.GetProperty("id").GetGuid(), amount = 100 };
        Guid child = await CreateSingleIngredientRecipeAsync(client, "Child with partial nutrition", item);
        Guid parent = await CreateSingleIngredientRecipeAsync(client, "Parent with partial nutrition", new { nestedRecipeId = child, amount = 2, expectedRecipeRevision = await ReadServingRevisionAsync(client, child) });
        JsonElement recipe = await client.GetFromJsonAsync<JsonElement>($"/api/v1/recipes/{parent}");
        Assert.Equal(1, recipe.GetProperty("missingIngredientCount").GetInt32());
        Assert.Equal(300, recipe.GetProperty("totalCalories").GetDouble());
        AssertUnknownFields(recipe, "fiberPerBase");

        JsonElement meal = await PostMeasuredMealAsync(client, item, zero, new { recipeId = parent, amount = 1, expectedRecipeRevision = recipe.GetProperty("servingRevision").GetString() });
        string path = $"/api/v1/meals/{meal.GetProperty("id").GetGuid()}";
        AssertPartialMeal(meal);
        AssertPartialMeal(await client.GetFromJsonAsync<JsonElement>(path));
        string dashboardPath = FormattableString.Invariant($"/api/v1/dashboard?date={meal.GetProperty("date").GetDateTime():yyyy-MM-dd}&timeZoneId=UTC&locale=en");
        JsonElement dashboard = await client.GetFromJsonAsync<JsonElement>(dashboardPath);
        AssertPartialMeal(Assert.Single(dashboard.GetProperty("meals").GetProperty("items").EnumerateArray()));
        using HttpResponseMessage repeated = await client.PostAsJsonAsync($"{path}/repeat", new { targetDate = DateTime.UtcNow.Date.AddDays(-1) });
        await AssertStatusCodeAsync(HttpStatusCode.Created, repeated);
        AssertPartialMeal(await repeated.Content.ReadFromJsonAsync<JsonElement>());

        Guid textRecipe = await CreateSingleIngredientRecipeAsync(client, "Text only", new { textName = "Chocolate", amountText = "120 g", amount = 0 });
        JsonElement textMeal = await PostMeasuredMealAsync(client, new { recipeId = textRecipe, amount = 1, expectedRecipeRevision = await ReadServingRevisionAsync(client, textRecipe) });
        AssertUnknownFields(textMeal, "caloriesPerBase", "proteinsPerBase", "fatsPerBase", "carbsPerBase", "fiberPerBase", "alcoholPerBase");
        JsonElement zeroMeal = await PostMeasuredMealAsync(client, zero);
        Assert.Equal(0, zeroMeal.GetProperty("totalCalories").GetDouble());
        AssertUnknownFields(zeroMeal);
    }

    [RequiresDockerFact]
    public async Task StatisticsSummary_RefreshesIncompleteCaloriesOrMacrosAfterSavingAMealAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        JsonElement knownMacros = await CreateMeasuredProductAsync(client, "Known macros", 100, ["fiberPerBase", "alcoholPerBase"]);
        JsonElement unknownFat = await CreateMeasuredProductAsync(client, "Unknown fat", 150, ["fatsPerBase"]);
        JsonElement unknownEnergy = await CreateMeasuredProductAsync(client, "Unknown energy", 0, ["caloriesPerBase"]);
        DateTime start = DateTime.UtcNow.Date.AddDays(-3);
        DateTime end = start.AddDays(3).AddMilliseconds(-1);
        string period = FormattableString.Invariant($"dateFrom={start:O}&dateTo={end:O}&timeZoneId=UTC");
        string day = FormattableString.Invariant($"dateFrom={start:O}&dateTo={start.AddDays(1).AddMilliseconds(-1):O}&bodyDateFrom={start:yyyy-MM-dd}&bodyDateTo={start:yyyy-MM-dd}");
        string summary = $"/api/v1/statistics/summary?{day}&timeZoneId=UTC&quantizationDays=1&includeBodyMetrics=false";

        await SaveStatisticsMealAsync(client, knownMacros, start.AddHours(8));
        await SaveStatisticsMealAsync(client, unknownEnergy, start.AddDays(1).AddHours(8));
        await SaveStatisticsMealAsync(client, unknownFat, start.AddDays(2).AddHours(8), manualTotals: true);

        // Warm the exact URL the editor reloads after saving. Known zeroes and missing fiber or alcohol are safe.
        JsonElement before = await client.GetFromJsonAsync<JsonElement>(summary);
        AssertNutritionBucket(Assert.Single(before.GetProperty("nutrition").EnumerateArray()), 1, 100, incomplete: false);

        await SaveStatisticsMealAsync(client, unknownFat, start.AddHours(13));
        JsonElement after = await client.GetFromJsonAsync<JsonElement>(summary);
        AssertNutritionBucket(Assert.Single(after.GetProperty("nutrition").EnumerateArray()), 2, 250, incomplete: true);

        JsonElement daily = await client.GetFromJsonAsync<JsonElement>($"/api/v1/statistics?{period}&quantizationDays=1");
        Assert.Collection(daily.EnumerateArray(),
            bucket => AssertNutritionBucket(bucket, 2, 250, incomplete: true),
            bucket => AssertNutritionBucket(bucket, 1, 0, incomplete: true),
            bucket => AssertNutritionBucket(bucket, 1, 220, incomplete: false));

        JsonElement aggregate = await client.GetFromJsonAsync<JsonElement>($"/api/v1/statistics?{period}&quantizationDays=3");
        AssertNutritionBucket(Assert.Single(aggregate.EnumerateArray()), 4, 470, incomplete: true);
    }

    private static async Task SaveStatisticsMealAsync(HttpClient client, JsonElement product, DateTime date, bool manualTotals = false) {
        var request = new CreateMealHttpRequest(date, "Breakfast", Comment: null, ImageUrl: null, ImageAssetId: null,
            [new MealItemHttpRequest(product.GetProperty("id").GetGuid(), RecipeId: null, Amount: 100)]);
        if (manualTotals) {
            request = request with {
                IsNutritionAutoCalculated = false,
                ManualCalories = 220,
                ManualProteins = 15,
                ManualFats = 8,
                ManualCarbs = 22,
                ManualFiber = 0,
                ManualAlcohol = 0,
            };
        }
        using HttpResponseMessage response = await client.PostAsJsonAsync("/api/v1/meals", request);
        await AssertStatusCodeAsync(HttpStatusCode.Created, response);
    }

    private static void AssertNutritionBucket(JsonElement bucket, int meals, double calories, bool incomplete) =>
        Assert.Multiple(
            () => Assert.Equal(meals, bucket.GetProperty("mealCount").GetInt32()),
            () => Assert.Equal(calories, bucket.GetProperty("totalCalories").GetDouble()),
            () => Assert.Equal(incomplete, bucket.GetProperty("hasIncompleteCaloriesOrMacros").GetBoolean()));

    private static async Task<string> ReadServingRevisionAsync(HttpClient client, Guid recipeId) {
        JsonElement recipe = await client.GetFromJsonAsync<JsonElement>($"/api/v1/recipes/{recipeId}");
        return recipe.GetProperty("servingRevision").GetString()!;
    }

    private static void AssertPartialMeal(JsonElement meal) {
        Assert.Equal(450, meal.GetProperty("totalCalories").GetDouble());
        AssertUnknownFields(meal, "fiberPerBase");
        JsonElement[] items = [.. meal.GetProperty("items").EnumerateArray()];
        Assert.Equal(3, items.Length);
        Assert.Equal(2, items.Count(item => item.TryGetProperty("unknownNutrients", out JsonElement fields) && fields.ValueKind == JsonValueKind.Array));
    }

    private static void AssertUnknownFields(JsonElement source, params string[] expected) {
        string?[] actual = source.TryGetProperty("unknownNutrients", out JsonElement fields) && fields.ValueKind == JsonValueKind.Array
            ? [.. fields.EnumerateArray().Select(field => field.GetString())] : [];
        Assert.Equal(expected, actual);
    }

    private static async Task AssertMeasurementConflictAsync(HttpResponseMessage response) {
        await AssertStatusCodeAsync(HttpStatusCode.Conflict, response);
        Assert.Equal("Product.MeasurementConflict", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
    }

    private static object MealWith(params object[] items) => new {
        date = DateTime.UtcNow.Date.AddHours(8),
        mealType = "Breakfast",
        items,
        isNutritionAutoCalculated = true,
    };

    private static object RecipeWith(object ingredient) => new {
        name = "Serving",
        servings = 1,
        visibility = "Private",
        language = "en",
        languageConfirmed = true,
        calculateNutritionAutomatically = true,
        steps = new[] { new { description = "Mix", ingredients = new[] { ingredient } } },
    };

    private static async Task<JsonElement> PostMeasuredMealAsync(HttpClient client, params object[] items) {
        using HttpResponseMessage response = await client.PostAsJsonAsync("/api/v1/meals", MealWith(items));
        await AssertStatusCodeAsync(HttpStatusCode.Created, response);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private static async Task<JsonElement> CreateMeasuredProductAsync(HttpClient client, string name, int calories, string[]? unknownNutrients = null) {
        using HttpResponseMessage created = await client.PostAsJsonAsync("/api/v1/products", new {
            name,
            productType = "Other",
            baseUnit = "G",
            baseAmount = 100,
            defaultPortionAmount = 250,
            caloriesPerBase = calories,
            proteinsPerBase = 0,
            fatsPerBase = 0,
            carbsPerBase = 0,
            fiberPerBase = 0,
            alcoholPerBase = 0,
            visibility = "Private",
            unknownNutrients,
        });
        await AssertStatusCodeAsync(HttpStatusCode.Created, created);
        return await created.Content.ReadFromJsonAsync<JsonElement>();
    }
}
