using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Modules.Meals.Presentation.Responses;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class HttpCreationReplayTests {
    private const string PlannedMealsPath = "/api/v1/meals/planned";
    private const string PlannedMealsPeriod = PlannedMealsPath + "?date=2028-02-28&toDate=2028-02-29";

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Meals.Application.Commands.CreatePlannedMeal.CreatePlannedMealCommand")]
    public async Task PlannedMeal_ReplayAndCorrectionsStayBoundToOneOwnedRecipeAndDateAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User owner = await CreateUserAsync(db);
        User other = await CreateUserAsync(db);
        using HttpClient client = Client(factory, owner);
        using HttpClient second = Client(factory, other);
        Guid productId = await CreateAsync(second, "/api/v1/products", Product());
        Guid recipeId = await CreateAsync(second, "/api/v1/recipes", Recipe(productId));
        owner.SetTimeZone("Asia/Kathmandu");
        var plan = MealPlan.CreateForUser(owner.Id, "Lunch", description: null, DietType.Balanced, 1, 2000);
        MealPlanMeal meal = plan.AddDay(1).AddMeal(MealType.Lunch, new RecipeId(recipeId), 1);
        var date = new DateOnly(2028, 2, 29);
        plan.Start(date);
        db.MealPlans.Add(plan);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        JsonElement active = await client.GetFromJsonAsync<JsonElement>("/api/v1/meal-plans/active");
        string? serving = active.GetProperty("days")[0].GetProperty("meals")[0].GetProperty("recipeServingRevision").GetString();
        Assert.NotNull(serving);
        var body = new CreatePlannedMealHttpRequest(meal.Id.Value, date, recipeId, serving, 1.5);
        using HttpResponseMessage foreign = await second.PostAsJsonAsync(PlannedMealsPath, body);
        using HttpResponseMessage wrongDate = await client.PostAsJsonAsync(PlannedMealsPath, body with { Date = date.AddDays(-1) });
        using HttpResponseMessage staleRecipe = await client.PostAsJsonAsync(PlannedMealsPath, body with { ExpectedRecipeRevision = "stale" });
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Conflict, foreign.StatusCode),
            () => Assert.Equal(HttpStatusCode.Conflict, wrongDate.StatusCode),
            () => Assert.Equal(HttpStatusCode.Conflict, staleRecipe.StatusCode));
        Assert.False(await db.Meals.AnyAsync(entry => entry.UserId == owner.Id));

        using HttpResponseMessage recorded = await client.PostAsJsonAsync(PlannedMealsPath, body);
        Assert.Equal(HttpStatusCode.Created, recorded.StatusCode);
        PlannedMealHttpResponse? created = await recorded.Content.ReadFromJsonAsync<PlannedMealHttpResponse>();
        Assert.NotNull(created);
        using HttpResponseMessage replay = await client.PostAsJsonAsync(PlannedMealsPath, body);
        Assert.Equal(HttpStatusCode.Conflict, replay.StatusCode);
        Assert.Empty((await second.GetFromJsonAsync<PlannedMealHttpResponse[]>(PlannedMealsPeriod))!);
        Assert.Equal(created, Assert.Single((await client.GetFromJsonAsync<PlannedMealHttpResponse[]>(PlannedMealsPeriod))!));
        Assert.True(await db.AchievementEvaluationOutbox.AnyAsync(message => message.UserId == owner.Id));
        JsonElement diary = await client.GetFromJsonAsync<JsonElement>($"/api/v1/meals/{created.MealId}");
        DateTime local = TimeZoneInfo.ConvertTimeFromUtc(diary.GetProperty("date").GetDateTime(), TimeZoneInfo.FindSystemTimeZoneById("Asia/Kathmandu"));
        Assert.Multiple(
            () => Assert.Equal(date, DateOnly.FromDateTime(local)),
            () => Assert.Equal(120, created.CaloriesPerServing),
            () => Assert.Equal("Lunch", diary.GetProperty("mealType").GetString()),
            () => Assert.Equal(180, diary.GetProperty("totalCalories").GetDouble()),
            () => Assert.Equal(recipeId, diary.GetProperty("items")[0].GetProperty("recipeId").GetGuid()));

        await AssertPlannedMealCorrectionsAsync(client, second, created);
        Assert.False(await db.Meals.AnyAsync(entry => entry.UserId == owner.Id));
    }

    private static async Task AssertPlannedMealCorrectionsAsync(HttpClient client, HttpClient second, PlannedMealHttpResponse created) {
        string target = $"{PlannedMealsPath}/{created.MealId}";
        string original = $"{target}?expectedRevision={created.Revision}";
        using HttpResponseMessage edited = await client.PatchAsJsonAsync(original, new UpdatePlannedMealHttpRequest(0.5));
        Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
        PlannedMealHttpResponse? changed = await edited.Content.ReadFromJsonAsync<PlannedMealHttpResponse>();
        Assert.NotNull(changed);
        Assert.Equal(changed, Assert.Single((await client.GetFromJsonAsync<PlannedMealHttpResponse[]>(PlannedMealsPeriod))!));
        JsonElement updated = await client.GetFromJsonAsync<JsonElement>($"/api/v1/meals/{created.MealId}");
        using HttpResponseMessage staleEdit = await client.PatchAsJsonAsync(original, new UpdatePlannedMealHttpRequest(2));
        using HttpResponseMessage staleDelete = await client.DeleteAsync(original);
        using HttpResponseMessage missingRevision = await client.DeleteAsync(target);
        Assert.Multiple(
            () => Assert.Equal(0.5, changed.Servings),
            () => Assert.Equal(created.CaloriesPerServing, changed.CaloriesPerServing),
            () => Assert.Equal(60, updated.GetProperty("totalCalories").GetDouble()),
            () => Assert.Equal(HttpStatusCode.Conflict, staleEdit.StatusCode),
            () => Assert.Equal(HttpStatusCode.Conflict, staleDelete.StatusCode),
            () => Assert.Equal(HttpStatusCode.BadRequest, missingRevision.StatusCode));

        string latest = $"{target}?expectedRevision={changed.Revision}";
        using HttpResponseMessage foreignDelete = await second.DeleteAsync(latest);
        Assert.Equal(HttpStatusCode.NotFound, foreignDelete.StatusCode);
        using HttpResponseMessage deleted = await client.DeleteAsync(latest);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.Empty((await client.GetFromJsonAsync<PlannedMealHttpResponse[]>(PlannedMealsPeriod))!);
    }
}
