using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Modules.Favorites.Presentation.Features.FavoriteRecipes.Requests;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Results;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using System.Globalization;
using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Products.Presentation.Requests;
using FoodDiary.Modules.Recipes.Presentation.Requests;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed partial class RecipePostgresApiFlowTests(PostgresApiWebApplicationFactory factory)
    : IClassFixture<PostgresApiWebApplicationFactory> {
    private static readonly JsonSerializerOptions JsonOptions = new() {
        PropertyNameCaseInsensitive = true,
    };

    [RequiresDockerFact]
    public async Task RecipesOverview_AndRecent_ReturnFavoritePreviewRecentItemsAndFavoriteFlags() {
        HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        Guid ingredientId = (await CreateIngredientProductAsync(client)).Id;
        Guid firstRecipeId = await CreateRecipeAsync(client, ingredientId, "Overview Salad");
        Guid favoriteRecipeId = await CreateRecipeAsync(client, ingredientId, "Overview Soup");

        HttpResponseMessage favoriteResponse = await client.PostAsJsonAsync(
            "/api/v1/favorite-recipes",
            new AddFavoriteRecipeHttpRequest(favoriteRecipeId, "Favorite soup"));
        favoriteResponse.EnsureSuccessStatusCode();

        HttpResponseMessage mealResponse = await client.PostAsJsonAsync(
            "/api/v1/meals",
            new CreateMealHttpRequest(
                DateTime.UtcNow.Date,
                "Dinner",
                Comment: null,
                ImageUrl: null,
                ImageAssetId: null,
                [new MealItemHttpRequest(ProductId: null, favoriteRecipeId, 250) {
                    ExpectedRecipeRevision = await ReadServingRevisionAsync(client, favoriteRecipeId),
                }]));
        mealResponse.EnsureSuccessStatusCode();

        HttpResponseMessage overviewResponse = await client.GetAsync("/api/v1/recipes/overview?page=1&limit=10&includePublic=true&recentLimit=10&favoriteLimit=10");
        HttpResponseMessage recentResponse = await client.GetAsync("/api/v1/recipes/recent?limit=10&includePublic=true");

        overviewResponse.EnsureSuccessStatusCode();
        recentResponse.EnsureSuccessStatusCode();

        using var overviewJson = JsonDocument.Parse(await overviewResponse.Content.ReadAsStringAsync());
        using var recentJson = JsonDocument.Parse(await recentResponse.Content.ReadAsStringAsync());

        JsonElement overviewRoot = overviewJson.RootElement;
        JsonElement recentItems = recentJson.RootElement;
        JsonElement favoriteItems = overviewRoot.GetProperty("favoriteItems");
        JsonElement recentOverviewItems = overviewRoot.GetProperty("recentItems");
        JsonElement allRecipes = overviewRoot["allRecipes"]["data"];

        Assert.Equal(1, overviewRoot.GetProperty("favoriteTotalCount").GetInt32());
        Assert.Contains(favoriteItems.EnumerateArray(), item => item.GetProperty("recipeId").GetGuid() == favoriteRecipeId);
        Assert.Contains(recentOverviewItems.EnumerateArray(), item => item.GetProperty("id").GetGuid() == favoriteRecipeId);
        Assert.Contains(recentItems.EnumerateArray(), item => item.GetProperty("id").GetGuid() == favoriteRecipeId);

        JsonElement favoriteRecipe = allRecipes.EnumerateArray().Single(item => item.GetProperty("id").GetGuid() == favoriteRecipeId);
        JsonElement nonFavoriteRecipe = allRecipes.EnumerateArray().Single(item => item.GetProperty("id").GetGuid() == firstRecipeId);
        Assert.True(favoriteRecipe.GetProperty("isFavorite").GetBoolean());
        Assert.NotEqual(Guid.Empty, favoriteRecipe.GetProperty("favoriteRecipeId").GetGuid());
        Assert.False(nonFavoriteRecipe.GetProperty("isFavorite").GetBoolean());

        // Each recipe uses 200 g at 200 kcal / 100 g and yields two servings.
        const string filter = "search=postgres&sortBy=name&caloriesFrom=200&caloriesTo=200&limit=1&favoriteLimit=0";
        foreach (string scope in new[] { "mine", "favorites", "recent" }) {
            JsonElement page = await client.GetFromJsonAsync<JsonElement>($"/api/v1/recipes/overview?scope={scope}&{filter}");
            Assert.Equal(2, page.GetProperty("mineTotalCount").GetInt32());
            Assert.Equal(1, page.GetProperty("favoriteTotalCount").GetInt32());
            Assert.Equal(scope is "mine" ? 2 : 1, page["allRecipes"]["totalItems"].GetInt32());
            JsonElement item = Assert.Single(page["allRecipes"]["data"].EnumerateArray());
            Assert.Equal(scope is "mine" ? firstRecipeId : favoriteRecipeId, item.GetProperty("id").GetGuid());
            Assert.Empty(page["recentItems"].EnumerateArray());
        }
    }

    [RequiresDockerFact]
    public async Task RecipesOverview_PickerExcludesBeforePagingAndKeepsServingRevisionsAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        Guid ingredientId = (await CreateIngredientProductAsync(client)).Id;
        Guid first = await CreateRecipeAsync(client, ingredientId, "Picker A");
        Guid second = await CreateRecipeAsync(client, ingredientId, "Picker B");
        string servingRevision = await ReadServingRevisionAsync(client, second);
        using HttpResponseMessage favorite = await client.PostAsJsonAsync("/api/v1/favorite-recipes",
            new AddFavoriteRecipeHttpRequest(second, "Picker favorite"));
        favorite.EnsureSuccessStatusCode();
        _ = await PostMeasuredMealAsync(client, new { recipeId = second, amount = 1, expectedRecipeRevision = servingRevision });

        const string url = "/api/v1/recipes/overview?picker=true&includePublic=false&limit=1&sortBy=name";
        string excludeFirst = $"{url}&excludedRecipeId={first}";
        JsonElement overview = await client.GetFromJsonAsync<JsonElement>(excludeFirst);
        JsonElement row = Assert.Single(overview["allRecipes"]["data"].EnumerateArray());
        JsonElement recent = Assert.Single(overview["recentItems"].EnumerateArray());
        Assert.Multiple(
            () => Assert.Equal(1, overview["allRecipes"]["totalItems"].GetInt32()),
            () => Assert.Equal(1, overview["allRecipes"]["totalPages"].GetInt32()),
            () => Assert.Empty(overview["favoriteItems"].EnumerateArray()),
            () => Assert.Equal(2, overview.GetProperty("mineTotalCount").GetInt32()));
        Assert.All(new[] { row, recent }, item => Assert.Multiple(
            () => Assert.Equal(second, item.GetProperty("id").GetGuid()),
            () => Assert.True(item.GetProperty("isFavorite").GetBoolean()),
            () => Assert.Equal(servingRevision, item.GetProperty("servingRevision").GetString()),
            () => Assert.Null(item.GetProperty("revision").GetString()),
            () => Assert.Empty(item.GetProperty("steps").EnumerateArray()),
            () => Assert.Empty(item.GetProperty("images").EnumerateArray()),
            () => Assert.Equal(400, item.GetProperty("totalCalories").GetDouble()),
            () => Assert.Equal(2, item.GetProperty("servings").GetInt32())));

        foreach (string suffix in new[] { "", "&scope=recent", "&scope=favorites" }) {
            JsonElement filtered = await client.GetFromJsonAsync<JsonElement>(
                $"{excludeFirst}&caloriesFrom=200&caloriesTo=200{suffix}");
            JsonElement hit = Assert.Single(filtered["allRecipes"]["data"].EnumerateArray());
            Assert.Equal(second, hit.GetProperty("id").GetGuid());
            Assert.Equal(servingRevision, hit.GetProperty("servingRevision").GetString());
        }
        JsonElement excluded = await client.GetFromJsonAsync<JsonElement>($"{url}&excludedRecipeId={second}");
        Assert.Empty(excluded["recentItems"].EnumerateArray());
        JsonElement normal = await client.GetFromJsonAsync<JsonElement>("/api/v1/recipes/overview?includePublic=false&caloriesFrom=400");
        Assert.All(normal["allRecipes"]["data"].EnumerateArray(), item => Assert.NotEmpty(item.GetProperty("steps").EnumerateArray()));
        Assert.Equal(2, normal["allRecipes"]["totalItems"].GetInt32());
    }

    [RequiresDockerFact]
    public async Task RecipesOverview_PickerDistinguishesUnknownCaloriesFromZeroAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        Guid unknown = await CreateSingleIngredientRecipeAsync(client, "Unknown", new { textName = "Salt", amountText = "a pinch", amount = 0 });
        Guid zeroSource = (await CreateMeasuredProductAsync(client, "Zero", calories: 0)).GetProperty("id").GetGuid();
        Guid zero = await CreateSingleIngredientRecipeAsync(client, "Zero", new { productId = zeroSource, amount = 100 });
        const string url = "/api/v1/recipes/overview?picker=true&includePublic=false";
        JsonElement overview = await client.GetFromJsonAsync<JsonElement>(url);
        JsonElement incomplete = overview["allRecipes"]["data"].EnumerateArray().Single(x => x.GetProperty("id").GetGuid() == unknown);
        Assert.Equal(1, incomplete.GetProperty("missingIngredientCount").GetInt32());
        Assert.Equal(JsonValueKind.Null, incomplete.GetProperty("totalCalories").ValueKind);
        JsonElement filtered = await client.GetFromJsonAsync<JsonElement>(url + "&caloriesTo=0");
        Assert.Equal(zero, Assert.Single(filtered["allRecipes"]["data"].EnumerateArray()).GetProperty("id").GetGuid());
    }

    [RequiresDockerFact]
    public async Task RecipesOverview_AcceptsTheFullRecipeNameAndRejectsLongerSearchesAsync() {
        using HttpClient client = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(client, await RegisterAndGetBrowserSessionAsync(client));
        Guid ingredientId = (await CreateIngredientProductAsync(client)).Id;
        string name = new('я', Recipe.NameMaxLength);
        Guid recipeId = await CreateRecipeAsync(client, ingredientId, name);
        string url = "/api/v1/recipes/overview?scope=mine&search=" + Uri.EscapeDataString(name);
        JsonElement page = await client.GetFromJsonAsync<JsonElement>(url);
        Assert.Equal(recipeId, Assert.Single(page["allRecipes"]["data"].EnumerateArray()).GetProperty("id").GetGuid());
        using HttpResponseMessage response = await client.GetAsync(url + "a");
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    private static async Task<Guid> CreateRecipeAsync(HttpClient client, Guid ingredientId, string name) {
        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/recipes",
            new CreateRecipeHttpRequest(
                name,
                "Recipe description",
                "Recipe comment",
                "main_courses",
                ImageUrl: null,
                ImageAssetId: null,
                10,
                20,
                2,
                "Private",
                CalculateNutritionAutomatically: true,
                ManualCalories: null,
                ManualProteins: null,
                ManualFats: null,
                ManualCarbs: null,
                ManualFiber: null,
                ManualAlcohol: null,
                [
                    new RecipeStepHttpRequest(
                        "Cook",
                        "Cook recipe",
                        [new RecipeIngredientHttpRequest(ingredientId, NestedRecipeId: null, 200)],
                        ImageUrl: null,
                        ImageAssetId: null),
                ])).ConfigureAwait(false);
        response.EnsureSuccessStatusCode();

        RecipePayload? payload = await response.Content.ReadFromJsonAsync<RecipePayload>(JsonOptions).ConfigureAwait(false);
        Assert.NotNull(payload);
        return payload.Id;
    }

    [RequiresDockerFact]
    public async Task NestedRecipe_CycleAccessDuplicateAndDeletion_PreservePostgresBoundaries() {
        using HttpClient owner = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(owner, await RegisterAndGetBrowserSessionAsync(owner));
        using HttpClient stranger = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(stranger, await RegisterAndGetBrowserSessionAsync(stranger));
        ProductPayload product = await CreateIngredientProductAsync(owner);
        var expected = new ExpectedRecipe("Nested base", "Description", "Private note", "main_courses",
            5, 10, 4, "Private", "Cook", "Cook ingredient", 100, 400, 20, 10, 60, 8, 0);
        CreateRecipeHttpRequest baseRequest = CreateRecipeRequest(expected, product.Id) with {
            CalculateNutritionAutomatically = false,
            ManualCalories = 400,
            ManualProteins = 20,
            ManualFats = 10,
            ManualCarbs = 60,
            ManualFiber = 8,
            ManualAlcohol = 0,
        };
        HttpResponseMessage baseResponse = await owner.PostAsJsonAsync("/api/v1/recipes", baseRequest);
        await AssertStatusCodeAsync(HttpStatusCode.Created, baseResponse);
        RecipePayload child = (await baseResponse.Content.ReadFromJsonAsync<RecipePayload>(JsonOptions))!;
        Assert.NotNull(child);
        RecipeStepHttpRequest nestedStep = new("Mix", "Mix nested recipe",
            [new RecipeIngredientHttpRequest(ProductId: null, child.Id, Amount: 2) {
                ExpectedRecipeRevision = await ReadServingRevisionAsync(owner, child.Id),
            }], ImageUrl: null, ImageAssetId: null);
        CreateRecipeHttpRequest parentRequest = CreateRecipeRequest(expected, product.Id) with {
            Name = "Nested parent",
            Servings = 2,
            Steps = [nestedStep],
        };
        HttpResponseMessage parentResponse = await owner.PostAsJsonAsync("/api/v1/recipes", parentRequest);
        await AssertStatusCodeAsync(HttpStatusCode.Created, parentResponse);
        RecipePayload parent = (await parentResponse.Content.ReadFromJsonAsync<RecipePayload>(JsonOptions))!;
        Assert.NotNull(parent);
        using var parentJson = JsonDocument.Parse(await owner.GetStringAsync($"/api/v1/recipes/{parent.Id}"));
        Assert.Equal(200, parentJson.RootElement.GetProperty("totalCalories").GetDouble());

        await AssertStatusCodeAsync(HttpStatusCode.NotFound, await stranger.GetAsync($"/api/v1/recipes/{parent.Id}"));
        await AssertStatusCodeAsync(HttpStatusCode.NotFound, await stranger.DeleteAsync($"/api/v1/recipes/{parent.Id}"));
        await AssertStatusCodeAsync(HttpStatusCode.NotFound,
            await stranger.PostAsJsonAsync($"/api/v1/recipes/{parent.Id}/duplicate", new { }));

        string parentRevision = parentJson.RootElement.GetProperty("servingRevision").GetString()!;
        UpdateRecipeHttpRequest cycleRequest = UpdateRecipeRequest(expected, product.Id) with {
            Name = "Must not persist",
            Steps = [new RecipeStepHttpRequest("Cycle", "Invalid cycle",
                [new RecipeIngredientHttpRequest(ProductId: null, parent.Id, Amount: 1) { ExpectedRecipeRevision = parentRevision }], ImageUrl: null, ImageAssetId: null)],
        };
        HttpResponseMessage cycleResponse = await owner.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(owner, $"/api/v1/recipes/{child.Id}"), cycleRequest);
        await AssertStatusCodeAsync(HttpStatusCode.BadRequest, cycleResponse);
        Assert.Contains("already used", await cycleResponse.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        // HTTP rejects mutation of a used recipe first; exercise cycle validation against the real lookup adapters too.
        await using (AsyncServiceScope scope = factory.Services.CreateAsyncScope()) {
            FoodDiaryDbContext context = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            var childId = new RecipeId(child.Id);
            Recipe storedChild = await context.Recipes.SingleAsync(value => value.Id == childId);
            Result cycleResult = await RecipeIngredientAccessService.EnsureIngredientsAccessibleAsync(
                [new RecipeStepInput(1, "Invalid cycle", Title: null, ImageUrl: null, ImageAssetId: null,
                    [new RecipeIngredientInput(ProductId: null, parent.Id, Amount: 1) { ExpectedRecipeRevision = parentRevision }])],
                childId,
                storedChild.UserId,
                scope.ServiceProvider.GetRequiredService<IProductMeasurementReadService>(),
                scope.ServiceProvider.GetRequiredService<IRecipeLookupService>(),
                CancellationToken.None);
            Assert.True(cycleResult.IsFailure);
            Assert.Contains("circular dependency", cycleResult.Error.Message, StringComparison.Ordinal);
        }
        await AssertRecipeDetailAsync(owner, child.Id, product.Id, expected);
        await AssertStatusCodeAsync(HttpStatusCode.BadRequest, await owner.DeleteAsync($"/api/v1/recipes/{child.Id}"));

        HttpResponseMessage duplicateResponse = await owner.PostAsJsonAsync($"/api/v1/recipes/{parent.Id}/duplicate", new { });
        await AssertStatusCodeAsync(HttpStatusCode.OK, duplicateResponse);
        RecipePayload duplicate = (await duplicateResponse.Content.ReadFromJsonAsync<RecipePayload>(JsonOptions))!;
        Assert.NotNull(duplicate);
        Assert.NotEqual(parent.Id, duplicate.Id);
        using var duplicateJson = JsonDocument.Parse(await owner.GetStringAsync($"/api/v1/recipes/{duplicate.Id}"));
        Assert.Equal(200, duplicateJson.RootElement.GetProperty("totalCalories").GetDouble());
        Assert.NotEqual(
            parentJson.RootElement["steps"][0]["id"].GetGuid(),
            duplicateJson.RootElement["steps"][0]["id"].GetGuid());
        Assert.Equal(child.Id, duplicateJson.RootElement["steps"][0]["ingredients"][0]["nestedRecipeId"].GetGuid());
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, await owner.DeleteAsync($"/api/v1/recipes/{parent.Id}"));
        await AssertStatusCodeAsync(HttpStatusCode.BadRequest, await owner.DeleteAsync($"/api/v1/recipes/{child.Id}"));
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, await owner.DeleteAsync($"/api/v1/recipes/{duplicate.Id}"));
        await AssertStatusCodeAsync(HttpStatusCode.NoContent, await owner.DeleteAsync($"/api/v1/recipes/{child.Id}"));
        await AssertStatusCodeAsync(HttpStatusCode.NotFound, await owner.GetAsync($"/api/v1/recipes/{child.Id}"));
    }

    [RequiresDockerFact]
    public async Task CreateUpdateReadRecipe_PersistsIngredientsAndOverviewPayloadAgainstPostgres() {
        HttpClient client = factory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        ProductPayload product = await CreateIngredientProductAsync(client);
        var createdExpected = new ExpectedRecipe(
            Name: "Postgres Recipe Flow",
            Description: "Created recipe description",
            Comment: "Created recipe comment",
            Category: "main_courses",
            PrepTime: 5,
            CookTime: 25,
            Servings: 2,
            Visibility: "Private",
            StepTitle: "Cook",
            StepInstruction: "Cook ingredient.",
            IngredientAmount: 150,
            TotalCalories: 300,
            TotalProteins: 15,
            TotalFats: 7.5,
            TotalCarbs: 45,
            TotalFiber: 6,
            TotalAlcohol: 0);

        HttpResponseMessage createResponse = await client.PostAsJsonAsync(
            "/api/v1/recipes",
            CreateRecipeRequest(createdExpected, product.Id));
        RecipePayload? recipe = await createResponse.Content.ReadFromJsonAsync<RecipePayload>(JsonOptions);

        await AssertStatusCodeAsync(HttpStatusCode.Created, createResponse);
        Assert.NotNull(recipe);

        await AssertRecipeDetailAsync(client, recipe.Id, product.Id, createdExpected);
        await AssertRecipeOverviewAsync(client, recipe.Id, product.Id, createdExpected);

        var updatedExpected = new ExpectedRecipe(
            Name: "Postgres Recipe Flow Updated",
            Description: "Updated recipe description",
            Comment: "Updated recipe comment",
            Category: "soups",
            PrepTime: 8,
            CookTime: 30,
            Servings: 3,
            Visibility: "Private",
            StepTitle: "Finish",
            StepInstruction: "Finish ingredient.",
            IngredientAmount: 200,
            TotalCalories: 400,
            TotalProteins: 20,
            TotalFats: 10,
            TotalCarbs: 60,
            TotalFiber: 8,
            TotalAlcohol: 0);

        HttpResponseMessage updateResponse = await client.PatchAsJsonAsync(
            await EditorRoute.ForCurrentAsync(client, $"/api/v1/recipes/{recipe.Id}"),
            UpdateRecipeRequest(updatedExpected, product.Id));

        await AssertStatusCodeAsync(HttpStatusCode.OK, updateResponse);
        await AssertRecipeDetailAsync(client, recipe.Id, product.Id, updatedExpected);
        await AssertRecipeOverviewAsync(client, recipe.Id, product.Id, updatedExpected);
    }

    private static CreateRecipeHttpRequest CreateRecipeRequest(ExpectedRecipe expected, Guid productId) =>
        new(
            expected.Name,
            expected.Description,
            expected.Comment,
            expected.Category,
            ImageUrl: null,
            ImageAssetId: null,
            expected.PrepTime,
            expected.CookTime,
            expected.Servings,
            expected.Visibility,
            CalculateNutritionAutomatically: true,
            ManualCalories: null,
            ManualProteins: null,
            ManualFats: null,
            ManualCarbs: null,
            ManualFiber: null,
            ManualAlcohol: null,
            [
                new RecipeStepHttpRequest(
                    expected.StepTitle,
                    expected.StepInstruction,
                    [new RecipeIngredientHttpRequest(productId, NestedRecipeId: null, expected.IngredientAmount)],
                    ImageUrl: null,
                    ImageAssetId: null),
            ]);

    private static UpdateRecipeHttpRequest UpdateRecipeRequest(ExpectedRecipe expected, Guid productId) =>
        new(
            expected.Name,
            expected.Description,
            ClearDescription: false,
            expected.Comment,
            ClearComment: false,
            expected.Category,
            ClearCategory: false,
            ImageUrl: null,
            ClearImageUrl: false,
            ImageAssetId: null,
            ClearImageAssetId: false,
            expected.PrepTime,
            expected.CookTime,
            expected.Servings,
            expected.Visibility,
            CalculateNutritionAutomatically: true,
            ManualCalories: null,
            ManualProteins: null,
            ManualFats: null,
            ManualCarbs: null,
            ManualFiber: null,
            ManualAlcohol: null,
            [
                new RecipeStepHttpRequest(
                    expected.StepTitle,
                    expected.StepInstruction,
                    [new RecipeIngredientHttpRequest(productId, NestedRecipeId: null, expected.IngredientAmount)],
                    ImageUrl: null,
                    ImageAssetId: null),
            ]);

    private static async Task AssertRecipeDetailAsync(HttpClient client, Guid recipeId, Guid productId, ExpectedRecipe expected) {
        HttpResponseMessage response = await client.GetAsync($"/api/v1/recipes/{recipeId}").ConfigureAwait(false);
        await AssertStatusCodeAsync(HttpStatusCode.OK, response).ConfigureAwait(false);

        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync().ConfigureAwait(false));
        AssertRecipeJson(json.RootElement, productId, expected);
    }

    private static async Task AssertRecipeOverviewAsync(HttpClient client, Guid recipeId, Guid productId, ExpectedRecipe expected) {
        HttpResponseMessage response = await client.GetAsync("/api/v1/recipes/overview?page=1&limit=10&includePublic=true&recentLimit=10&favoriteLimit=10").ConfigureAwait(false);
        await AssertStatusCodeAsync(HttpStatusCode.OK, response).ConfigureAwait(false);

        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync().ConfigureAwait(false));
        JsonElement recipe = json.RootElement["allRecipes"]
            ["data"]
            .EnumerateArray()
            .Single(item => item.GetProperty("id").GetGuid() == recipeId);

        AssertRecipeJson(recipe, productId, expected);
    }

    private static void AssertRecipeJson(JsonElement recipe, Guid productId, ExpectedRecipe expected) {
        Assert.Equal(expected.Name, recipe.GetProperty("name").GetString());
        Assert.Equal(expected.Description, recipe.GetProperty("description").GetString());
        Assert.Equal(expected.Comment, recipe.GetProperty("comment").GetString());
        Assert.Equal(expected.Category, recipe.GetProperty("category").GetString());
        Assert.Equal(expected.PrepTime, recipe.GetProperty("prepTime").GetInt32());
        Assert.Equal(expected.CookTime, recipe.GetProperty("cookTime").GetInt32());
        Assert.Equal(expected.Servings, recipe.GetProperty("servings").GetInt32());
        Assert.Equal(expected.Visibility, recipe.GetProperty("visibility").GetString());
        Assert.Equal(expected.TotalCalories, recipe.GetProperty("totalCalories").GetDouble(), precision: 2);
        Assert.Equal(expected.TotalProteins, recipe.GetProperty("totalProteins").GetDouble(), precision: 2);
        Assert.Equal(expected.TotalFats, recipe.GetProperty("totalFats").GetDouble(), precision: 2);
        Assert.Equal(expected.TotalCarbs, recipe.GetProperty("totalCarbs").GetDouble(), precision: 2);
        Assert.Equal(expected.TotalFiber, recipe.GetProperty("totalFiber").GetDouble(), precision: 2);
        Assert.Equal(expected.TotalAlcohol, recipe.GetProperty("totalAlcohol").GetDouble(), precision: 2);

        JsonElement steps = recipe.GetProperty("steps");
        JsonElement step = Assert.Single(steps.EnumerateArray());
        Assert.Equal(expected.StepTitle, step.GetProperty("title").GetString());
        Assert.Equal(expected.StepInstruction, step.GetProperty("instruction").GetString());

        JsonElement ingredient = Assert.Single(step.GetProperty("ingredients").EnumerateArray());
        Assert.Equal(productId, ingredient.GetProperty("productId").GetGuid());
        Assert.Equal(expected.IngredientAmount, ingredient.GetProperty("amount").GetDouble(), precision: 2);
    }

    private static async Task<ProductPayload> CreateIngredientProductAsync(HttpClient client) {
        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/products",
            new CreateProductHttpRequest(
                Barcode: null,
                "Postgres Recipe Ingredient",
                Brand: "Recipe Test",
                "Grain",
                Category: "Pantry",
                Description: "Ingredient for recipe flow",
                Comment: null,
                ImageUrl: null,
                ImageAssetId: null,
                "G",
                100,
                100,
                200,
                10,
                5,
                30,
                4,
                0,
                "Private")).ConfigureAwait(false);

        await AssertStatusCodeAsync(HttpStatusCode.Created, response).ConfigureAwait(false);
        ProductPayload? payload = await response.Content.ReadFromJsonAsync<ProductPayload>(JsonOptions).ConfigureAwait(false);
        Assert.NotNull(payload);
        return payload;
    }

    private static async Task<string> RegisterAndGetBrowserSessionAsync(HttpClient client) {
        string email = $"postgres-recipe-tests-{Guid.NewGuid():N}@example.com";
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
    private sealed record RecipePayload(Guid Id);

    [ExcludeFromCodeCoverage]
    private sealed record ExpectedRecipe(
        string Name,
        string Description,
        string Comment,
        string Category,
        int PrepTime,
        int CookTime,
        int Servings,
        string Visibility,
        string StepTitle,
        string StepInstruction,
        double IngredientAmount,
        double TotalCalories,
        double TotalProteins,
        double TotalFats,
        double TotalCarbs,
        double TotalFiber,
        double TotalAlcohol);
}
