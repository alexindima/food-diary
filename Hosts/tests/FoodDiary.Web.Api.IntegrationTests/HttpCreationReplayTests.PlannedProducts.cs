using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Modules.Meals.Presentation.Responses;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class HttpCreationReplayTests {
    private const string PlannedProductsPath = PlannedMealsPath + "/products";
    private const string PlannedProductsPeriod = PlannedProductsPath + "?date=2028-02-28&toDate=2028-02-29";

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Meals.Application.Commands.CreatePlannedProduct.CreatePlannedProductCommand")]
    public async Task PlannedProduct_RecordsOneOccurrenceAndCorrectsOnlyItsOwnDiaryItemAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User owner = await CreateUserAsync(db);
        User other = await CreateUserAsync(db);
        using HttpClient client = Client(factory, owner);
        using HttpClient second = Client(factory, other);
        Guid productId = await CreateAsync(second, "/api/v1/products", Product());
        owner.SetTimeZone("Asia/Kathmandu");
        var plan = MealPlan.CreateForUser(owner.Id, "Snack", description: null, DietType.Balanced, 1, 2000);
        MealPlanProduct row = plan.AddDay(1).AddProduct(MealType.Snack, new ProductId(productId), 75);
        var date = new DateOnly(2028, 2, 29);
        plan.Start(date);
        db.MealPlans.Add(plan);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        JsonElement active = await client.GetFromJsonAsync<JsonElement>("/api/v1/meal-plans/active");
        JsonElement source = active.GetProperty("days")[0].GetProperty("products")[0];
        Assert.Equal(row.Id.Value, source.GetProperty("id").GetGuid());
        Assert.Equal(100, source.GetProperty("baseAmount").GetDouble());
        Assert.Equal(120, source.GetProperty("caloriesPerBase").GetDouble());
        var body = new CreatePlannedProductHttpRequest(row.Id.Value, productId, date, 62.5,
            source.GetProperty("unit").GetString()!, source.GetProperty("measurementRevision").GetInt32());
        await AssertRejectedPlanProductsAsync(client, second, body);
        Assert.False(await db.Meals.AnyAsync(entry => entry.UserId == owner.Id));

        using HttpResponseMessage recorded = await client.PostAsJsonAsync(PlannedProductsPath, body);
        Assert.Equal(HttpStatusCode.Created, recorded.StatusCode);
        PlannedProductHttpResponse? created = await recorded.Content.ReadFromJsonAsync<PlannedProductHttpResponse>();
        Assert.NotNull(created);
        using HttpResponseMessage replay = await client.PostAsJsonAsync(PlannedProductsPath, body);
        Assert.Equal(HttpStatusCode.Conflict, replay.StatusCode);
        Assert.Empty((await second.GetFromJsonAsync<PlannedProductHttpResponse[]>(PlannedProductsPeriod))!);
        Assert.Empty((await client.GetFromJsonAsync<PlannedMealHttpResponse[]>(PlannedMealsPeriod))!);
        Assert.Equal(created, Assert.Single((await client.GetFromJsonAsync<PlannedProductHttpResponse[]>(PlannedProductsPeriod))!));
        JsonElement diary = await client.GetFromJsonAsync<JsonElement>($"/api/v1/meals/{created.MealId}");
        DateTime local = TimeZoneInfo.ConvertTimeFromUtc(diary.GetProperty("date").GetDateTime(), TimeZoneInfo.FindSystemTimeZoneById("Asia/Kathmandu"));
        Assert.Multiple(
            () => Assert.Equal(date, DateOnly.FromDateTime(local)),
            () => Assert.Equal(row.Id.Value, created.PlanProductId),
            () => Assert.Equal(body.Amount, created.Amount),
            () => Assert.Equal(120, created.CaloriesPerBase),
            () => Assert.Equal("Snack", diary.GetProperty("mealType").GetString()),
            () => Assert.Equal(75, diary.GetProperty("totalCalories").GetDouble()),
            () => Assert.Equal(productId, diary.GetProperty("items")[0].GetProperty("productId").GetGuid()));

        await AssertPlannedProductCorrectionsAsync(client, second, created);
        Assert.False(await db.Meals.AnyAsync(entry => entry.UserId == owner.Id));
        using HttpResponseMessage restored = await client.PostAsJsonAsync(PlannedProductsPath, body);
        Assert.Equal(HttpStatusCode.Created, restored.StatusCode);
    }

    private static async Task AssertRejectedPlanProductsAsync(HttpClient client, HttpClient second, CreatePlannedProductHttpRequest body) {
        using HttpResponseMessage foreign = await second.PostAsJsonAsync(PlannedProductsPath, body);
        using HttpResponseMessage wrongDate = await client.PostAsJsonAsync(PlannedProductsPath, body with { Date = body.Date.AddDays(-1) });
        using HttpResponseMessage swapped = await client.PostAsJsonAsync(PlannedProductsPath, body with { ProductId = Guid.NewGuid() });
        using HttpResponseMessage stale = await client.PostAsJsonAsync(PlannedProductsPath, body with {
            ExpectedMeasurementRevision = body.ExpectedMeasurementRevision + 1,
        });
        using HttpResponseMessage missing = await client.PostAsJsonAsync(PlannedProductsPath, new {
            body.PlanProductId,
            body.ProductId,
            body.Date,
            body.Amount,
            body.ExpectedUnit,
        });
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Conflict, foreign.StatusCode),
            () => Assert.Equal(HttpStatusCode.Conflict, wrongDate.StatusCode),
            () => Assert.Equal(HttpStatusCode.Conflict, swapped.StatusCode),
            () => Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode),
            () => Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode));
    }

    private static async Task AssertPlannedProductCorrectionsAsync(HttpClient client, HttpClient second, PlannedProductHttpResponse created) {
        string target = $"{PlannedMealsPath}/{created.MealId}";
        string original = $"{PlannedProductsPath}/{created.MealId}?expectedRevision={created.Revision}";
        string recipeRoute = $"{target}?expectedRevision={created.Revision}";
        using HttpResponseMessage wrongType = await client.PatchAsJsonAsync(recipeRoute, new UpdatePlannedMealHttpRequest(2));
        Assert.Equal(HttpStatusCode.Conflict, wrongType.StatusCode);
        using HttpResponseMessage edited = await client.PatchAsJsonAsync(original, new UpdatePlannedProductHttpRequest(50));
        Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
        PlannedProductHttpResponse? changed = await edited.Content.ReadFromJsonAsync<PlannedProductHttpResponse>();
        Assert.NotNull(changed);
        Assert.Equal(changed, Assert.Single((await client.GetFromJsonAsync<PlannedProductHttpResponse[]>(PlannedProductsPeriod))!));
        JsonElement updated = await client.GetFromJsonAsync<JsonElement>($"/api/v1/meals/{created.MealId}");
        using HttpResponseMessage staleEdit = await client.PatchAsJsonAsync(original, new UpdatePlannedProductHttpRequest(100));
        using HttpResponseMessage staleDelete = await client.DeleteAsync(recipeRoute);
        Assert.Multiple(
            () => Assert.Equal(50, changed.Amount),
            () => Assert.Equal(created.CaloriesPerBase, changed.CaloriesPerBase),
            () => Assert.Equal(60, updated.GetProperty("totalCalories").GetDouble()),
            () => Assert.Equal(HttpStatusCode.Conflict, staleEdit.StatusCode),
            () => Assert.Equal(HttpStatusCode.Conflict, staleDelete.StatusCode));

        string latest = $"{target}?expectedRevision={changed.Revision}";
        using HttpResponseMessage foreignDelete = await second.DeleteAsync(latest);
        Assert.Equal(HttpStatusCode.NotFound, foreignDelete.StatusCode);
        using HttpResponseMessage deleted = await client.DeleteAsync(latest);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.Empty((await client.GetFromJsonAsync<PlannedProductHttpResponse[]>(PlannedProductsPeriod))!);
    }
}
