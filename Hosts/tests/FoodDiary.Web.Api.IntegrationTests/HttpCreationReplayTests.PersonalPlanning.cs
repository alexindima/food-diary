using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Requests;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;
using FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Requests;
using FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Responses;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class HttpCreationReplayTests {
    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.CreatePersonalMealPlan.CreatePersonalMealPlanCommand")]
    public async Task PersonalPlan_RechecksPrivateRecipesAndReplaysOnlyOneConfirmedPlanAsync() {
        var cache = new LosingCompletionStore();
        await using WebApplicationFactory<Program> host = WithCache(cache);
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User owner = await CreateUserAsync(db);
        using HttpClient client = Client(host, owner);
        using HttpClient other = Client(host, await CreateUserAsync(db));
        Guid productId = await CreateAsync(client, "/api/v1/products", Product() with { Visibility = "Private" });
        Guid recipeId = await CreateAsync(client, "/api/v1/recipes", Recipe(productId) with { Visibility = "Private" });
        const string plans = "/api/v1/meal-plans";
        var proposal = new CreatePersonalMealPlanHttpRequest("Week", [new PersonalPlanMealHttpRequest(2, "Lunch", recipeId, 1)]);
        using HttpResponseMessage forbidden = await other.PostAsJsonAsync($"{plans}/preview", proposal);
        await AssertConflictAsync(forbidden, "MealPlan.PersonalPlanChanged");

        using HttpResponseMessage review = await client.PostAsJsonAsync($"{plans}/preview", proposal);
        Assert.Equal(HttpStatusCode.OK, review.StatusCode);
        PersonalPlanPreviewHttpResponse? preview = await review.Content.ReadFromJsonAsync<PersonalPlanPreviewHttpResponse>();
        Assert.NotNull(preview);
        Assert.NotNull(preview.Plan.Revision);
        Assert.Equal(100, Assert.Single(preview.Ingredients).Amount);
        CreatePersonalMealPlanHttpRequest confirm = proposal with { ExpectedRevision = preview.Plan.Revision };
        using HttpResponseMessage changed = await PostAsync(client, plans, confirm with { Name = "Different week" }, Guid.NewGuid().ToString("D"));
        await AssertConflictAsync(changed, "MealPlan.PersonalPlanChanged");
        Task<Guid[]> PlansAsync() => db.MealPlans.Where(plan => plan.UserId == owner.Id).Select(plan => plan.Id.Value).ToArrayAsync();
        Assert.Empty(await PlansAsync());
        Guid planId = await ReplayAsync(cache, client, plans, confirm, PlansAsync);
        MealPlanHttpResponse? saved = await client.GetFromJsonAsync<MealPlanHttpResponse>($"{plans}/{planId}");
        Assert.NotNull(saved);
        Assert.False(saved.IsCurated);
        Assert.Equal(7, saved.Days.Count);
        Assert.Empty(saved.Days[0].Meals);
        Assert.Equal(recipeId, Assert.Single(saved.Days[1].Meals).RecipeId);
        using HttpResponseMessage unseen = await other.GetAsync($"{plans}/{planId}");
        Assert.Equal(HttpStatusCode.NotFound, unseen.StatusCode);
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Commands.ChangeShoppingListItems.ChangeShoppingListItemsCommand")]
    public async Task ShoppingAppend_ReplaysCommittedRevisionAndRejectsAnotherStaleAppendAsync() {
        var cache = new LosingCompletionStore();
        await using WebApplicationFactory<Program> host = WithCache(cache);
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        using HttpClient client = Client(host, await CreateUserAsync(db));
        const string lists = "/api/v1/shopping-lists";
        var original = new CreateShoppingListHttpRequest("Weekend", [new ShoppingListItemHttpRequest(
            Id: null, ProductId: null, "Apples", 2, "Pcs", Category: null, Aisle: null, Note: null)]);
        Guid listId = await CreateAsync(client, lists, original);
        string path = $"{lists}/{listId}";
        ShoppingListHttpResponse? before = await client.GetFromJsonAsync<ShoppingListHttpResponse>(path);
        Assert.NotNull(before);
        var append = new AppendShoppingListItemsHttpRequest(before.Revision, [new NewShoppingListItemHttpRequest("Beans", "1 can")]);
        string key = Guid.NewGuid().ToString("D");
        cache.LoseNextCompletion();
        using HttpResponseMessage lost = await PostAsync(client, $"{path}/append", append, key);
        await AssertConflictAsync(lost, "Idempotency.LeaseLost");
        using HttpResponseMessage replay = await PostAsync(client, $"{path}/append", append, key);
        Assert.Equal(HttpStatusCode.OK, replay.StatusCode);
        using var receipt = JsonDocument.Parse(cache.LostResponse.Body!);
        Assert.True(JsonElement.DeepEquals(receipt.RootElement, await replay.Content.ReadFromJsonAsync<JsonElement>()));
        using HttpResponseMessage stale = await PostAsync(client, $"{path}/append", append, Guid.NewGuid().ToString("D"));
        await AssertConflictAsync(stale, "ShoppingList.RevisionConflict");
        ShoppingListHttpResponse? persisted = await client.GetFromJsonAsync<ShoppingListHttpResponse>(path);
        Assert.NotNull(persisted);
        Assert.Equal(receipt.RootElement.GetProperty("revision").GetString(), persisted.Revision);
        Assert.NotEqual(before.Revision, persisted.Revision, StringComparer.Ordinal);
        Assert.Collection(persisted.Items,
            item => Assert.Equal(Assert.Single(before.Items).Id, item.Id),
            item => Assert.Equal("1 can", item.Note));
    }
}
