using System.Net;
using System.Text.Json;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Requests;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Modules.Meals.Presentation.Responses;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Presentation.Responses;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using PlanRecipe = FoodDiary.Modules.Recipes.Domain.Entities.Recipe;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class HttpCreationReplayTests {
    private const string PlansPath = "/api/v1/meal-plans";

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AddMealPlanRecipe.AddMealPlanRecipeCommand")]
    public async Task AddPlanMeals_ReplaysOneEditOfAnActiveCopyWithoutChangingTheCatalogOrDiaryAsync() {
        var cache = new LosingCompletionStore();
        await using WebApplicationFactory<Program> host = WithCache(cache);
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User owner = await CreateUserAsync(db);
        using HttpClient client = Client(host, owner);
        (MealPlanHttpResponse before, AddMealPlanRecipeHttpRequest edit) = await PreparePlanEditAsync(db, client, owner, adopt: true);
        Assert.NotNull(before.SourcePlanId);
        string catalog = $"{PlansPath}/{before.SourcePlanId}";
        string path = $"{PlansPath}/{before.Id}/meals";
        MealPlanHttpResponse? template = await client.GetFromJsonAsync<MealPlanHttpResponse>(catalog);
        Assert.NotNull(template);
        Assert.Null(template.Revision);
        MealPlanMealHttpResponse oldLunch = Assert.Single(before.Days[1].Meals);
        Assert.NotNull(oldLunch.RecipeServingRevision);
        var log = new CreatePlannedMealHttpRequest(oldLunch.Id, new DateOnly(2028, 2, 29), oldLunch.RecipeId, oldLunch.RecipeServingRevision, 1.5);
        using HttpResponseMessage logged = await client.PostAsJsonAsync(PlannedMealsPath, log);
        Assert.Equal(HttpStatusCode.Created, logged.StatusCode);
        PlannedMealHttpResponse? entry = await logged.Content.ReadFromJsonAsync<PlannedMealHttpResponse>();
        Assert.NotNull(entry);

        string key = Guid.NewGuid().ToString("D");
        cache.LoseNextCompletion();
        using HttpResponseMessage lost = await PostAsync(client, path, edit, key);
        await AssertConflictAsync(lost, "Idempotency.LeaseLost");
        using HttpResponseMessage replay = await PostAsync(client, path, edit, key);
        Assert.Equal(HttpStatusCode.OK, replay.StatusCode);
        using var receipt = JsonDocument.Parse(cache.LostResponse.Body!);
        Assert.True(JsonElement.DeepEquals(receipt.RootElement, await replay.Content.ReadFromJsonAsync<JsonElement>()));
        using HttpResponseMessage reused = await PostAsync(client, path, edit with { MealType = "Snack" }, key);
        await AssertConflictAsync(reused, "Idempotency.Conflict");

        MealPlanHttpResponse? saved = await client.GetFromJsonAsync<MealPlanHttpResponse>($"{PlansPath}/{before.Id}");
        MealPlanHttpResponse? active = await client.GetFromJsonAsync<MealPlanHttpResponse>($"{PlansPath}/active");
        Assert.NotNull(saved);
        Assert.NotNull(active);
        Assert.NotNull(saved.Revision);
        Assert.Equivalent(receipt.RootElement.Deserialize<MealPlanHttpResponse>(JsonSerializerOptions.Web), saved, strict: true);
        MealPlanMealHttpResponse added = Assert.Single(saved.Days[0].Meals, meal => string.Equals(meal.MealType, "Lunch", StringComparison.Ordinal));
        MealPlanMealHttpResponse breakfast = Assert.Single(saved.Days[0].Meals, meal => string.Equals(meal.MealType, "Breakfast", StringComparison.Ordinal));
        MealPlanMealHttpResponse replaced = Assert.Single(saved.Days[1].Meals);
        Assert.Multiple(
            () => Assert.Equal(before.Id, saved.Id),
            () => Assert.Equal((before.Id, before.StartDate), (active.Id, active.StartDate)),
            () => Assert.Equal(before.SourcePlanId, saved.SourcePlanId),
            () => Assert.Equal(330, saved.AverageCaloriesPerDay),
            () => Assert.NotEqual(before.Revision, saved.Revision, StringComparer.Ordinal),
            () => Assert.Equal(before.Days.Select(day => day.Id), saved.Days.Select(day => day.Id)),
            () => Assert.Equal(Assert.Single(before.Days[0].Meals), breakfast),
            () => Assert.Equal(before.Days[2].Meals, saved.Days[2].Meals),
            () => Assert.Equal((edit.RecipeId, 2, 300d), (added.RecipeId, added.Servings, added.Calories)),
            () => Assert.Equal(("Lunch", edit.RecipeId, 3, 450d), (replaced.MealType, replaced.RecipeId, replaced.Servings, replaced.Calories)),
            () => Assert.NotEqual(oldLunch.Id, replaced.Id));
        MealPlanHttpResponse? source = await client.GetFromJsonAsync<MealPlanHttpResponse>(catalog);
        Assert.NotNull(source);
        Assert.Equivalent(template.Days, source.Days, strict: true);
        Assert.Equal(entry, Assert.Single((await client.GetFromJsonAsync<PlannedMealHttpResponse[]>(PlannedMealsPeriod))!));
        Assert.Equal(1, await db.Meals.CountAsync(meal => meal.UserId == owner.Id));
    }

    [RequiresDockerFact]
    public async Task AddPlanMeals_RejectsUnconfirmedReplacementsAndStaleServingsWithoutWritingTheFirstDayAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User owner = await CreateUserAsync(db);
        using HttpClient client = Client(factory, owner);
        (MealPlanHttpResponse before, AddMealPlanRecipeHttpRequest edit) = await PreparePlanEditAsync(db, client, owner);
        string plan = $"{PlansPath}/{before.Id}";
        Task<HttpResponseMessage> SubmitAsync(object body) => PostAsync(client, $"{plan}/meals", body, Guid.NewGuid().ToString("D"));

        using HttpResponseMessage unconfirmed = await SubmitAsync(edit with { Days = [edit.Days[0], edit.Days[1] with { Replace = false }] });
        await AssertConflictAsync(unconfirmed, "MealPlan.PersonalPlanChanged");
        using HttpResponseMessage empty = await SubmitAsync(edit with { Days = [edit.Days[0] with { Replace = true }] });
        await AssertConflictAsync(empty, "MealPlan.PersonalPlanChanged");
        using HttpResponseMessage missing = await SubmitAsync(new { edit.RecipeId, edit.ExpectedRecipeRevision, edit.MealType, edit.Days });
        using HttpResponseMessage omitted = await SubmitAsync(new {
            edit.RecipeId,
            edit.ExpectedRecipeRevision,
            edit.MealType,
            edit.ExpectedRevision,
            Days = new[] { new { Day = 1, Servings = 1 } },
        });
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode),
            () => Assert.Equal(HttpStatusCode.BadRequest, omitted.StatusCode));

        PlanRecipe recipe = await db.Recipes.SingleAsync(item => item.Id == new RecipeId(edit.RecipeId));
        recipe.UpdateTimingAndServings(servings: 4);
        await db.SaveChangesAsync();
        using HttpResponseMessage stale = await SubmitAsync(edit);
        await AssertConflictAsync(stale, "MealPlan.PersonalPlanChanged");
        Assert.Equivalent(before, await client.GetFromJsonAsync<MealPlanHttpResponse>(plan), strict: true);
    }

    [RequiresDockerFact]
    public async Task AddPlanMeals_RequiresAnOwnedPlanAndCurrentAccessToEveryRecipeAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User owner = await CreateUserAsync(db);
        User author = await CreateUserAsync(db);
        using HttpClient client = Client(factory, owner);
        using HttpClient other = Client(factory, author);
        (MealPlanHttpResponse before, AddMealPlanRecipeHttpRequest edit) = await PreparePlanEditAsync(db, client, owner, adopt: true, author: author);
        string plan = $"{PlansPath}/{before.Id}";
        using HttpResponseMessage foreign = await PostAsync(other, $"{plan}/meals", edit, Guid.NewGuid().ToString("D"));
        using HttpResponseMessage curated = await PostAsync(client, $"{PlansPath}/{before.SourcePlanId}/meals", edit, Guid.NewGuid().ToString("D"));
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.NotFound, foreign.StatusCode),
            () => Assert.Equal(HttpStatusCode.NotFound, curated.StatusCode));

        PlanRecipe incoming = await db.Recipes.SingleAsync(recipe => recipe.Id == new RecipeId(edit.RecipeId));
        incoming.ChangeVisibility(Visibility.Private);
        await db.SaveChangesAsync();
        using HttpResponseMessage denied = await PostAsync(client, $"{plan}/meals", edit, Guid.NewGuid().ToString("D"));
        await AssertConflictAsync(denied, "MealPlan.PersonalPlanChanged");
        Assert.Equivalent(before, await client.GetFromJsonAsync<MealPlanHttpResponse>(plan), strict: true);

        incoming.ChangeVisibility(Visibility.Public);
        var existingId = new RecipeId(Assert.Single(before.Days[1].Meals).RecipeId);
        PlanRecipe existing = await db.Recipes.SingleAsync(recipe => recipe.Id == existingId);
        existing.ChangeVisibility(Visibility.Private);
        await db.SaveChangesAsync();
        MealPlanHttpResponse? hidden = await client.GetFromJsonAsync<MealPlanHttpResponse>(plan);
        Assert.NotNull(hidden);
        Assert.Null(hidden.Revision);
        Assert.True(hidden.Days[1].HasUnavailableMeals);
        using HttpResponseMessage unseen = await PostAsync(client, $"{plan}/meals", edit, Guid.NewGuid().ToString("D"));
        await AssertConflictAsync(unseen, "MealPlan.PersonalPlanChanged");
        existing.ChangeVisibility(Visibility.Public);
        await db.SaveChangesAsync();
        Assert.Equivalent(before, await client.GetFromJsonAsync<MealPlanHttpResponse>(plan), strict: true);
    }

    [RequiresDockerFact]
    public async Task AddPlanMeals_ConcurrentEditsOfDifferentDaysRequireANewPlanRevisionAsync() {
        var cache = new LosingCompletionStore();
        await using WebApplicationFactory<Program> host = WithCache(cache);
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User owner = await CreateUserAsync(db);
        using HttpClient client = Client(host, owner);
        (MealPlanHttpResponse before, AddMealPlanRecipeHttpRequest edit) = await PreparePlanEditAsync(db, client, owner);
        string plan = $"{PlansPath}/{before.Id}";
        Task<HttpResponseMessage> AddAsync(int day) => PostAsync(client, $"{plan}/meals",
            edit with { Days = [new MealPlanRecipeDayHttpRequest(day, 1, Replace: false)] }, Guid.NewGuid().ToString("D"));

        cache.RequireConcurrentPair();
        Task<HttpResponseMessage> first = AddAsync(1);
        Task<HttpResponseMessage> last = AddAsync(3);
        using HttpResponseMessage a = await first;
        using HttpResponseMessage b = await last;
        HttpResponseMessage winner = a.IsSuccessStatusCode ? a : b;
        Assert.Equal(HttpStatusCode.OK, winner.StatusCode);
        await AssertConflictAsync(a.IsSuccessStatusCode ? b : a, "MealPlan.PersonalPlanChanged");
        MealPlanHttpResponse? saved = await client.GetFromJsonAsync<MealPlanHttpResponse>(plan);
        Assert.NotNull(saved);
        Assert.Equivalent(await winner.Content.ReadFromJsonAsync<MealPlanHttpResponse>(), saved, strict: true);
        Assert.NotEqual(before.Revision, saved.Revision, StringComparer.Ordinal);
        MealPlanDayHttpResponse updated = Assert.Single(saved.Days, day => day.Meals.Any(meal => meal.RecipeId == edit.RecipeId));
        Assert.Equal(a.IsSuccessStatusCode ? 1 : 3, updated.DayNumber);
    }

    private static async Task<(MealPlanHttpResponse, AddMealPlanRecipeHttpRequest)> PreparePlanEditAsync(
        FoodDiaryDbContext db, HttpClient client, User owner, bool adopt = false, User? author = null) {
        var salad = PlanRecipe.Create((author ?? owner).Id, "Salad", 2);
        salad.SetManualNutrition(240, 10, 6, 30, 4, 0);
        var soup = PlanRecipe.Create((author ?? owner).Id, "Soup", 3, visibility: author is null ? Visibility.Private : Visibility.Public);
        soup.SetManualNutrition(450, 18, 9, 60, 8, 0);
        MealPlan plan = adopt
            ? MealPlan.CreateCurated("Three days", description: null, DietType.Balanced, 3, 2000)
            : MealPlan.CreateForUser(owner.Id, "Three days", description: null, DietType.Balanced, 3, 2000);
        plan.AddDay(1).AddMeal(MealType.Breakfast, salad.Id);
        plan.AddDay(2).AddMeal(MealType.Lunch, salad.Id);
        plan.AddDay(3).AddMeal(MealType.Dinner, salad.Id);
        db.AddRange(salad, soup, plan);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        Guid planId = plan.Id.Value;
        if (adopt) {
            using HttpResponseMessage started = await client.PostAsJsonAsync($"{PlansPath}/{planId}/start",
                new StartMealPlanHttpRequest(new DateOnly(2028, 2, 28), "none"));
            Assert.Equal(HttpStatusCode.OK, started.StatusCode);
            MealPlanHttpResponse? copy = await started.Content.ReadFromJsonAsync<MealPlanHttpResponse>();
            Assert.NotNull(copy);
            Assert.Equal(planId, copy.SourcePlanId);
            planId = copy.Id;
        }
        MealPlanHttpResponse? before = await client.GetFromJsonAsync<MealPlanHttpResponse>($"{PlansPath}/{planId}");
        RecipeHttpResponse? recipe = await client.GetFromJsonAsync<RecipeHttpResponse>($"/api/v1/recipes/{soup.Id.Value}");
        Assert.NotNull(before);
        Assert.NotNull(before.Revision);
        Assert.NotNull(recipe);
        Assert.NotNull(recipe.ServingRevision);
        return (before, new AddMealPlanRecipeHttpRequest(recipe.Id, recipe.ServingRevision, "Lunch",
            [new MealPlanRecipeDayHttpRequest(1, 2, Replace: false), new MealPlanRecipeDayHttpRequest(2, 3, Replace: true)], before.Revision));
    }
}
