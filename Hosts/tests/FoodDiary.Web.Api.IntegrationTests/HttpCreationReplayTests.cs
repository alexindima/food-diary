using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Presentation.Requests;
using FoodDiary.Modules.Dietologist.Presentation.Requests;
using FoodDiary.Modules.Hydration.Presentation.Requests;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Requests;
using FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Requests;
using FoodDiary.Modules.Products.Presentation.Requests;
using FoodDiary.Modules.RecipeCommunity.Presentation.RecipeComments.Requests;
using FoodDiary.Modules.Recipes.Presentation.Requests;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed partial class HttpCreationReplayTests(TestAuthApiWebApplicationFactory factory) : IClassFixture<TestAuthApiWebApplicationFactory> {
    [RequiresDockerFact]
    public async Task Hydration_CompletionTimeout_ReplaysCommittedResultWithoutClaimingTheActiveLeaseAsync() {
        var cache = new TimeoutCompletionStore();
        await using WebApplicationFactory<Program> host = WithCache(cache);
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User actor = await CreateUserAsync(db);
        using HttpClient client = Client(host, actor);
        var body = new CreateHydrationEntryHttpRequest(DateTime.UtcNow.Date, 250);
        string key = Guid.NewGuid().ToString("D");
        const string path = "/api/v1/hydrations";

        using HttpResponseMessage lost = await PostAsync(client, path, body, key);
        await AssertConflictAsync(lost, "Idempotency.LeaseLost");
        using HttpResponseMessage replay = await PostAsync(client, "/api/v1/Hydrations/", body, key);
        using HttpResponseMessage again = await PostAsync(client, "/api/v1.0/hydrations", body, key);
        Assert.Equal(HttpStatusCode.Created, replay.StatusCode);
        Assert.Equal(HttpStatusCode.Created, again.StatusCode);
        Assert.NotNull(cache.OriginalResponse);
        using var original = JsonDocument.Parse(cache.OriginalResponse);
        Assert.True(JsonElement.DeepEquals(original.RootElement, await replay.Content.ReadFromJsonAsync<JsonElement>()));
        Assert.Equal(cache.OriginalLocation ?? "", replay.Headers.Location?.OriginalString ?? "");
        Assert.Equal(2, cache.ActiveLeaseHits);
        Assert.Equal(1, cache.CompletionAttempts);
        Assert.Equal(1, await db.HydrationEntries.CountAsync(e => e.UserId == actor.Id));

        // Even if the cache cannot check the hash, the database must never return a mismatched result.
        cache.ForceBusy = true;
        using HttpResponseMessage changed = await PostAsync(client, "/API/v1/hydrations/", body with { AmountMl = 500 }, key);
        await AssertConflictAsync(changed, "Idempotency.Conflict");
        using HttpResponseMessage unknown = await PostAsync(client, path, body, Guid.NewGuid().ToString("D"));
        await AssertConflictAsync(unknown, "Idempotency.InProgress");
        User other = await CreateUserAsync(db);
        using HttpClient second = Client(host, other);
        using HttpResponseMessage foreign = await PostAsync(second, path, body, key);
        await AssertConflictAsync(foreign, "Idempotency.InProgress");
        // Keep the original key and request digest. A stale or incompatible receipt must not become a new action.
        Assert.Equal(1, await db.Database.ExecuteSqlAsync($"""
            UPDATE "AtomicCommandReceipts" SET "UserId" = {other.Id.Value} WHERE "UserId" = {actor.Id.Value}
            """));
        using HttpResponseMessage wrongOwner = await PostAsync(client, path, body, key);
        await AssertConflictAsync(wrongOwner, "Idempotency.Conflict");
        Assert.Equal(1, await db.Database.ExecuteSqlAsync($"""
            UPDATE "AtomicCommandReceipts" SET "UserId" = {actor.Id.Value}, "ResponseType" = 'old-model' WHERE "UserId" = {other.Id.Value}
            """));
        using HttpResponseMessage wrongType = await PostAsync(client, path, body, key);
        await AssertConflictAsync(wrongType, "Idempotency.Conflict");
        Assert.Equal(1, await db.Database.ExecuteSqlAsync($"""
            UPDATE "AtomicCommandReceipts" SET "ExpiresOnUtc" = {DateTime.UtcNow.AddDays(-1)} WHERE "UserId" = {actor.Id.Value}
            """));
        using HttpResponseMessage expired = await PostAsync(client, path, body, key);
        await AssertConflictAsync(expired, "Idempotency.InProgress");
        Assert.False(await db.HydrationEntries.AnyAsync(e => e.UserId == other.Id));
        Assert.Equal(1, await db.HydrationEntries.CountAsync(e => e.UserId == actor.Id));
    }

    private static async Task AssertConflictAsync(HttpResponseMessage response, string error) {
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(error, (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Hydration.Application.Commands.CreateHydrationEntry.CreateHydrationEntryCommand")]
    public async Task Hydration_RetryDoesNotDoubleTheDailyTotalAndNewKeysStillCreateEntriesAsync() {
        var cache = new LosingCompletionStore();
        await using WebApplicationFactory<Program> host = WithCache(cache);
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User actor = await CreateUserAsync(db);
        using HttpClient client = Client(host, actor);
        var body = new CreateHydrationEntryHttpRequest(DateTime.UtcNow.Date, 250);
        string key = Guid.NewGuid().ToString("D");
        const string path = "/api/v1/hydrations";
        await ReplayAsync(cache, client, path, body, () => db.HydrationEntries.Where(e => e.UserId == actor.Id)
            .Select(e => e.Id.Value).ToArrayAsync(), key: key);

        using HttpResponseMessage conflict = await PostAsync(client, path, body with { AmountMl = 500 }, key);
        Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
        Assert.Equal("Idempotency.Conflict", (await conflict.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        Assert.Equal(250, await db.HydrationEntries.Where(e => e.UserId == actor.Id).SumAsync(e => e.AmountMl));

        using HttpResponseMessage another = await PostAsync(client, path, body, Guid.NewGuid().ToString("D"));
        Assert.Equal(HttpStatusCode.Created, another.StatusCode);
        Assert.Equal(500, await db.HydrationEntries.Where(e => e.UserId == actor.Id).SumAsync(e => e.AmountMl));
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Products.Application.Commands.CreateProduct.CreateProductCommand")]
    [WriteGuarantee("FoodDiary.Modules.Products.Application.Commands.DuplicateProduct.DuplicateProductCommand")]
    [WriteGuarantee("FoodDiary.Modules.Recipes.Application.Commands.CreateRecipe.CreateRecipeCommand")]
    [WriteGuarantee("FoodDiary.Modules.Recipes.Application.Commands.DuplicateRecipe.DuplicateRecipeCommand")]
    [WriteGuarantee("FoodDiary.Modules.RecipeCommunity.Application.RecipeComments.Commands.CreateRecipeComment.CreateRecipeCommentCommand")]
    public async Task Catalog_RetriesPreserveDetailsAndLocationForCreationAndDuplicationAsync() {
        var cache = new LosingCompletionStore();
        await using WebApplicationFactory<Program> host = WithCache(cache);
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User owner = await CreateUserAsync(db);
        using HttpClient client = Client(host, owner);
        Task<Guid[]> ProductIdsAsync() => db.Products.Where(p => p.UserId == owner.Id).Select(p => p.Id.Value).ToArrayAsync();
        Task<Guid[]> RecipeIdsAsync() => db.Recipes.Where(r => r.UserId == owner.Id).Select(r => r.Id.Value).ToArrayAsync();

        Guid productId = await ReplayAsync(cache, client, "/api/v1/products", Product(), ProductIdsAsync);
        await ReplayAsync(cache, client, $"/api/v1/products/{productId}/duplicate", new { }, ProductIdsAsync, HttpStatusCode.OK);
        Guid recipeId = await ReplayAsync(cache, client, "/api/v1/recipes", Recipe(productId), RecipeIdsAsync);
        await ReplayAsync(cache, client, $"/api/v1/recipes/{recipeId}/duplicate", new { }, RecipeIdsAsync, HttpStatusCode.OK);

        User guest = await CreateUserAsync(db);
        using HttpClient commenter = Client(host, guest);
        int notifications = await db.Notifications.CountAsync(n => n.UserId == owner.Id);
        await ReplayAsync(cache, commenter, $"/api/v1/recipes/{recipeId}/comments", new CreateRecipeCommentHttpRequest("Great idea"),
            () => db.RecipeComments.Where(c => c.UserId == guest.Id).Select(c => c.Id.Value).ToArrayAsync());
        Assert.Equal(notifications + 1, await db.Notifications.CountAsync(n => n.UserId == owner.Id));
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Recipes.Application.Commands.CreateRecipe.CreateRecipeCommand")]
    public async Task SerializableRecipe_ConcurrentRequestsWithAnEmptyCacheCommitOnceAsync() {
        var cache = new LosingCompletionStore();
        await using WebApplicationFactory<Program> host = WithCache(cache);
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User owner = await CreateUserAsync(db);
        using HttpClient client = Client(host, owner);
        Guid productId = await CreateAsync(client, "/api/v1/products", Product());
        CreateRecipeHttpRequest body = Recipe(productId);
        string key = Guid.NewGuid().ToString("D");

        async Task<Guid> SendAsync() {
            using HttpResponseMessage response = await PostAsync(client, "/api/v1/recipes", body, key);
            return await CreatedIdAsync(response);
        }

        cache.RequireConcurrentPair();
        Guid[] ids = await Task.WhenAll(SendAsync(), SendAsync());
        Guid saved = await db.Recipes.Where(r => r.UserId == owner.Id).Select(r => r.Id.Value).SingleAsync();
        Assert.All(ids, id => Assert.Equal(saved, id));
    }

    [RequiresDockerFact]
    public async Task CatalogUpdate_RequiresTheOriginalRevisionAndRejectsRestoringStaleDaysAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        using HttpClient first = Client(factory, await CreateUserAsync(db), RoleNames.Admin);
        using HttpClient second = Client(factory, await CreateUserAsync(db), RoleNames.Admin);
        Guid productId = await CreateAsync(first, "/api/v1/products", Product());
        Guid recipeId = await CreateAsync(first, "/api/v1/recipes", Recipe(productId));
        var published = new SaveCatalogMealPlanHttpRequest("Lunch plan", Description: null, "Balanced", 1, 2000, IsPublished: true,
            [new CatalogDayHttpRequest(1, [new CatalogMealHttpRequest("Lunch", recipeId, 1)])]);
        const string catalog = "/api/v1/admin/meal-plans";
        using HttpResponseMessage created = await first.PostAsJsonAsync(catalog, published);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        JsonElement initial = await created.Content.ReadFromJsonAsync<JsonElement>();
        string path = $"{catalog}/{initial.GetProperty("id").GetGuid()}";
        JsonElement opened = await second.GetFromJsonAsync<JsonElement>(path);
        string? revision = opened.GetProperty("revision").GetString();
        Assert.False(string.IsNullOrWhiteSpace(revision));
        Assert.Equal(initial.GetProperty("revision").GetString(), revision);

        using HttpResponseMessage withoutRevision = await first.PutAsJsonAsync(path, published);
        Assert.Equal(HttpStatusCode.BadRequest, withoutRevision.StatusCode);
        using HttpResponseMessage hidden = await first.PutAsJsonAsync(path, published with {
            ExpectedRevision = revision,
            IsPublished = false,
            Days = [],
        });
        Assert.Equal(HttpStatusCode.OK, hidden.StatusCode);
        JsonElement updated = await hidden.Content.ReadFromJsonAsync<JsonElement>();
        Assert.NotEqual(revision, updated.GetProperty("revision").GetString(), StringComparer.Ordinal);

        using HttpResponseMessage stale = await second.PutAsJsonAsync(path, published with { ExpectedRevision = revision, Name = "Stale title" });
        await AssertConflictAsync(stale, "MealPlan.RevisionConflict");
        JsonElement current = await second.GetFromJsonAsync<JsonElement>(path);
        Assert.True(JsonElement.DeepEquals(updated, current));
        Assert.Equal(published.Name, current.GetProperty("name").GetString());
        Assert.False(current.GetProperty("isCurated").GetBoolean());
        Assert.Equal(0, current.GetProperty("days").GetArrayLength());
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Admin.Application.Commands.CreateAdminLesson.CreateAdminLessonCommand")]
    [WriteGuarantee("FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.SaveCatalogMealPlan.SaveCatalogMealPlanCommand")]
    [WriteGuarantee("FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AdoptMealPlan.AdoptMealPlanCommand")]
    [WriteGuarantee("FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.GenerateShoppingList.GenerateShoppingListCommand")]
    [WriteGuarantee("FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Commands.CreateShoppingList.CreateShoppingListCommand")]
    public async Task Planning_RetriesPreserveNestedDaysItemsAndShoppingListRevisionsAsync() {
        var cache = new LosingCompletionStore();
        await using WebApplicationFactory<Program> host = WithCache(cache);
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User owner = await CreateUserAsync(db);
        using HttpClient admin = Client(host, owner, RoleNames.Admin);
        User customer = await CreateUserAsync(db);
        using HttpClient client = Client(host, customer);
        var lesson = new AdminLessonCreateHttpRequest("Planning", "Prepare meals", Summary: null, "en", "NutritionBasics", "Beginner", 3, 1);
        await ReplayAsync(cache, admin, "/api/v1/admin/lessons", lesson, () => db.NutritionLessons.Select(l => l.Id.Value).ToArrayAsync());

        Guid productId = await CreateAsync(admin, "/api/v1/products", Product());
        Guid recipeId = await CreateAsync(admin, "/api/v1/recipes", Recipe(productId));
        var catalog = new SaveCatalogMealPlanHttpRequest("Lunch plan", Description: null, "Balanced", 1, 2000, IsPublished: true,
            [new CatalogDayHttpRequest(1, [new CatalogMealHttpRequest("Lunch", recipeId, 1)])]);
        Guid planId = await ReplayAsync(cache, admin, "/api/v1/admin/meal-plans", catalog,
            () => db.MealPlans.Where(p => p.IsCurated).Select(p => p.Id.Value).ToArrayAsync());
        Guid adopted = await ReplayAsync(cache, client, $"/api/v1/meal-plans/{planId}/adopt", new { },
            () => db.MealPlans.Where(p => p.UserId == customer.Id).Select(p => p.Id.Value).ToArrayAsync());

        Task<Guid[]> ListsAsync() => db.ShoppingLists.Where(l => l.UserId == customer.Id).Select(l => l.Id.Value).ToArrayAsync();
        await ReplayAsync(cache, client, $"/api/v1/meal-plans/{adopted}/shopping-list", new { }, ListsAsync);
        var shopping = new CreateShoppingListHttpRequest("Other shopping", [new ShoppingListItemHttpRequest(
            Id: null, ProductId: null, "Apples", 2, "Pcs", Category: null, Aisle: null, Note: null)]);
        Guid shoppingId = await ReplayAsync(cache, client, "/api/v1/shopping-lists", shopping, ListsAsync);
        JsonElement persisted = await client.GetFromJsonAsync<JsonElement>($"/api/v1/shopping-lists/{shoppingId}");
        using var original = JsonDocument.Parse(cache.LostResponse.Body!);
        Assert.Equal(original.RootElement.GetProperty("revision").GetString(), persisted.GetProperty("revision").GetString());
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.Commands.CreateClientTask.CreateClientTaskCommand")]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.Commands.CreateRecommendation.CreateRecommendationCommand")]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.RecommendationTemplates.Commands.CreateRecommendationTemplate.CreateRecommendationTemplateCommand")]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.Commands.CreateRecommendationComment.CreateRecommendationCommentCommand")]
    public async Task Dietologist_RetriesDoNotRepeatTasksRecommendationsCommentsOrNotificationsAsync() {
        var cache = new LosingCompletionStore();
        await using WebApplicationFactory<Program> host = WithCache(cache);
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User owner = await CreateUserAsync(db);
        User specialist = await CreateUserAsync(db);
        using HttpClient client = Client(host, owner);
        using HttpClient dietologist = Client(host, specialist, RoleNames.Dietologist);
        if (!await db.Roles.AnyAsync(r => r.Name == RoleNames.Dietologist)) {
            db.Roles.Add(Role.Create(RoleNames.Dietologist));
            await db.SaveChangesAsync();
        }
        using HttpResponseMessage invite = await client.PostAsJsonAsync("/api/v1/dietologist/invite",
            new InviteDietologistHttpRequest(specialist.Email!, new DietologistPermissionsHttpRequest()));
        Assert.Equal(HttpStatusCode.NoContent, invite.StatusCode);
        Guid invitation = await db.DietologistInvitations.Where(i => i.ClientUserId == owner.Id).Select(i => i.Id.Value).SingleAsync();
        using HttpResponseMessage accepted = await dietologist.PostAsJsonAsync($"/api/v1/dietologist/invitations/{invitation}/accept-current-user", new { });
        Assert.Equal(HttpStatusCode.NoContent, accepted.StatusCode);

        int ownerNotifications = await db.Notifications.CountAsync(n => n.UserId == owner.Id);
        int specialistNotifications = await db.Notifications.CountAsync(n => n.UserId == specialist.Id);
        string prefix = $"/api/v1/dietologist/clients/{owner.Id.Value}";
        await ReplayAsync(cache, dietologist, $"{prefix}/tasks", new CreateClientTaskHttpRequest("Prepare lunch", Details: null, DueAtUtc: null),
            () => db.ClientTasks.Where(t => t.ClientUserId == owner.Id).Select(t => t.Id.Value).ToArrayAsync());
        await ReplayAsync(cache, dietologist, "/api/v1/dietologist/recommendation-templates", new RecommendationTemplateHttpRequest("Lunch", "Plan ahead"),
            () => db.RecommendationTemplates.Where(t => t.DietologistUserId == specialist.Id).Select(t => t.Id.Value).ToArrayAsync());
        Guid recommendation = await ReplayAsync(cache, dietologist, $"{prefix}/recommendations", new CreateRecommendationHttpRequest("Plan ahead"),
            () => db.Recommendations.Where(r => r.ClientUserId == owner.Id).Select(r => r.Id.Value).ToArrayAsync());
        await ReplayAsync(cache, client, $"/api/v1/recommendations/{recommendation}/comments", new CreateRecommendationCommentHttpRequest("Thank you"),
            () => db.RecommendationComments.Where(c => c.AuthorUserId == owner.Id).Select(c => c.Id.Value).ToArrayAsync());

        Assert.Equal(ownerNotifications + 2, await db.Notifications.CountAsync(n => n.UserId == owner.Id));
        Assert.Equal(specialistNotifications + 1, await db.Notifications.CountAsync(n => n.UserId == specialist.Id));
    }

    private static async Task<Guid> ReplayAsync(LosingCompletionStore cache, HttpClient client, string path, object request,
        Func<Task<Guid[]>> readIds, HttpStatusCode expected = HttpStatusCode.Created, string? key = null) {
        key ??= Guid.NewGuid().ToString("D");
        Guid[] before = await readIds();
        cache.LoseNextCompletion();
        using HttpResponseMessage first = await PostAsync(client, path, request, key);
        string firstBody = await first.Content.ReadAsStringAsync();
        Assert.True(first.StatusCode == HttpStatusCode.Conflict, $"{path} returned {first.StatusCode} {firstBody}");
        using var lost = JsonDocument.Parse(firstBody);
        Assert.Equal("Idempotency.LeaseLost", lost.RootElement.GetProperty("error").GetString());
        Guid[] committed = await readIds();
        Guid id = Assert.Single(committed.Except(before));
        (int status, string? body, string? location) = cache.LostResponse;
        Assert.Equal((int)expected, status);
        Assert.NotNull(body);
        using var original = JsonDocument.Parse(body);
        Assert.Equal(id, original.RootElement.GetProperty("id").GetGuid());

        using HttpResponseMessage replay = await PostAsync(client, path, request, key);
        Assert.Equal(expected, replay.StatusCode);
        JsonElement result = await replay.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(JsonElement.DeepEquals(original.RootElement, result), $"Response changed on replay for {path}.");
        Assert.Equal(location ?? "", replay.Headers.Location?.OriginalString ?? "");
        Assert.Equivalent(committed, await readIds(), strict: true);
        return id;
    }

    private WebApplicationFactory<Program> WithCache(IIdempotencyStore cache) =>
        factory.WithWebHostBuilder(builder => builder.ConfigureServices(services => {
            services.RemoveAll<IIdempotencyStore>();
            services.AddSingleton<IIdempotencyStore>(cache);
        }));

    private static HttpClient Client(WebApplicationFactory<Program> host, User actor, string? role = null) {
        HttpClient client = host.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, actor.Id.Value.ToString());
        if (role is not null) {
            client.DefaultRequestHeaders.Add(TestAuthenticationHandler.RoleHeader, role);
        }
        return client;
    }

    private static async Task<User> CreateUserAsync(FoodDiaryDbContext db) {
        var user = User.Create($"replay-{Guid.NewGuid():N}@example.com", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        db.Users.Add(user);
        await db.SaveChangesAsync();
        return user;
    }

    private static async Task<HttpResponseMessage> PostAsync(HttpClient client, string path, object body, string key) {
        using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
        request.Headers.Add("Idempotency-Key", key);
        return await client.SendAsync(request);
    }

    private static async Task<Guid> CreateAsync(HttpClient client, string path, object body) {
        using HttpResponseMessage response = await client.PostAsJsonAsync(path, body);
        return await CreatedIdAsync(response);
    }

    private static async Task<Guid> CreatedIdAsync(HttpResponseMessage response) {
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
    }

    private static CreateProductHttpRequest Product() =>
        new(Barcode: null, "Carrots", Brand: null, "Unknown", Category: null, Description: null, Comment: null,
            ImageUrl: null, ImageAssetId: null, "G", 100, 100, 120, 10, 5, 20, 3, 0, "Public");

    private static CreateRecipeHttpRequest Recipe(Guid productId) =>
        new("Carrot salad", "Lunch", Comment: null, "main_courses", ImageUrl: null, ImageAssetId: null, 5, 10, 2, "Public",
            CalculateNutritionAutomatically: true, ManualCalories: null, ManualProteins: null, ManualFats: null, ManualCarbs: null,
            ManualFiber: null, ManualAlcohol: null, [new RecipeStepHttpRequest("Mix", "Mix the ingredients",
                [new RecipeIngredientHttpRequest(productId, NestedRecipeId: null, 200)], ImageUrl: null, ImageAssetId: null)]);
}
