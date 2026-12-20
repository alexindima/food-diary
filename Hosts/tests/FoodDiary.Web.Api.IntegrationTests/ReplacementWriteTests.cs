using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Usda.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Wearables.Application.Abstractions.Common;
using FoodDiary.Modules.Wearables.Domain.Entities;
using FoodDiary.Modules.Wearables.Domain.Enums;
using FoodDiary.Modules.Wearables.Domain.ValueObjects;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class ReplacementWriteTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    [RequiresDockerFact]
    public async Task DisconnectWearable_CannotRemoveReplacementAtSameProviderAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = CreateUser(db);
        using HttpClient client = CreateClient(user);
        ProtectedWearableToken token = scope.ServiceProvider.GetRequiredService<IWearableTokenProtector>().Protect("synthetic-local");
        var connection = WearableConnection.Create(user.Id, WearableProvider.Fitbit, "account-a", token,
            refreshToken: null, tokenExpiresAtUtc: null);
        db.WearableConnections.Add(connection);
        await db.SaveChangesAsync();

        async Task<JsonElement> ReadAsync() =>
            (await client.GetFromJsonAsync<JsonElement>("/api/v1/wearables/connections"))[0];

        const string path = "/api/v1/wearables/Fitbit/disconnect";
        string original = Revision(await ReadAsync());
        connection.Reconnect("account-b", token, refreshToken: null, tokenExpiresAtUtc: null);
        await db.SaveChangesAsync();

        await AssertRejectedAsync(client, path, original);
        JsonElement replacement = await ReadAsync();
        Assert.True(replacement.GetProperty("isActive").GetBoolean());
        Assert.Equal("account-b", replacement.GetProperty("externalUserId").GetString());
        using HttpResponseMessage valid = await client.DeleteAsync($"{path}?expectedRevision={Revision(replacement)}");
        Assert.Equal(HttpStatusCode.NoContent, valid.StatusCode);
        Assert.False(await db.WearableConnections.AsNoTracking().AnyAsync(c => c.Id == connection.Id && c.IsActive));
    }

    [RequiresDockerFact]
    public async Task UnlinkUsda_CannotRemoveNewLinkAtSameProductAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = CreateUser(db);
        using HttpClient client = CreateClient(user);
        var product = Product.Create(user.Id, "Sample", MeasurementUnit.G, 100, 100, 45, 1, 1, 8, 0, 0);
        product.LinkToUsdaFood(1234);
        db.Products.Add(product);
        await db.SaveChangesAsync();

        string path = $"/api/v1/usda/products/{product.Id.Value}/link";
        string readPath = $"/api/v1/products/{product.Id.Value}";
        string original = Revision(await client.GetFromJsonAsync<JsonElement>(readPath));
        product.LinkToUsdaFood(5678);
        await db.SaveChangesAsync();

        await AssertRejectedAsync(client, path, original);
        Assert.Equal(5678, (await db.Products.AsNoTracking().SingleAsync(p => p.Id == product.Id)).UsdaFdcId);
        string current = Revision(await client.GetFromJsonAsync<JsonElement>(readPath));
        using HttpResponseMessage valid = await client.DeleteAsync($"{path}?expectedRevision={current}");
        Assert.Equal(HttpStatusCode.NoContent, valid.StatusCode);
        Assert.Null((await db.Products.AsNoTracking().SingleAsync(p => p.Id == product.Id)).UsdaFdcId);
    }

    [RequiresDockerFact]
    public async Task LinkUsda_RequiresSeenProductAndCannotReplaceNewerLinkOrUndoUnlinkAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = CreateUser(db);
        using HttpClient client = CreateClient(user);
        var product = Product.Create(user.Id, "Sample", MeasurementUnit.G, 100, 100, 45, 1, 1, 8, 0, 0);
        db.Products.Add(product);
        db.UsdaFoods.AddRange(new UsdaFood { FdcId = 230001, Description = "Local A" },
            new UsdaFood { FdcId = 230002, Description = "Local B" });
        await db.SaveChangesAsync();

        string path = $"/api/v1/usda/products/{product.Id.Value}/link";
        string readPath = $"/api/v1/products/{product.Id.Value}";
        string original = Revision(await client.GetFromJsonAsync<JsonElement>(readPath));
        using HttpResponseMessage missing = await client.PutAsJsonAsync(path, new { fdcId = 230001 });
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);

        async Task AssertPutAsync(string revision, int fdcId, HttpStatusCode expected) {
            using HttpResponseMessage response = await client.PutAsJsonAsync($"{path}?expectedRevision={revision}", new { fdcId });
            Assert.Equal(expected, response.StatusCode);
        }

        await AssertPutAsync(original, 230002, HttpStatusCode.NoContent);
        string linked = Revision(await client.GetFromJsonAsync<JsonElement>(readPath));
        Assert.NotEqual(original, linked, StringComparer.Ordinal);
        await AssertPutAsync(original, 230002, HttpStatusCode.NoContent);
        await AssertPutAsync(original, 230001, HttpStatusCode.Conflict);
        await AssertRejectedAsync(client, path, original);
        Assert.Equal(230002, (await db.Products.AsNoTracking().SingleAsync(p => p.Id == product.Id)).UsdaFdcId);
        using HttpResponseMessage deleted = await client.DeleteAsync($"{path}?expectedRevision={linked}");
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        await AssertPutAsync(linked, 230001, HttpStatusCode.Conflict);
        Assert.Null((await db.Products.AsNoTracking().SingleAsync(p => p.Id == product.Id)).UsdaFdcId);
    }

    [RequiresDockerFact]
    public async Task OldMealOrRecipeEditor_CannotRollbackCorrectedCompositionAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = CreateUser(db);
        using HttpClient client = CreateClient(user);
        var product = Product.Create(user.Id, "Food", MeasurementUnit.G, 100, 100, 150, 5, 7, 20, 1, 0);
        db.Products.Add(product);
        await db.SaveChangesAsync();
        Guid productId = product.Id.Value;
        DateTime date = DateTime.UtcNow.Date.AddHours(8);
        object Meal(double amount) => new {
            date,
            mealType = "Breakfast",
            comment = "Original",
            isNutritionAutoCalculated = true,
            items = new[] { new { productId, amount } },
        };
        object Recipe(double amount) => new {
            name = "Recipe",
            servings = 1,
            visibility = "Private",
            language = "en",
            languageConfirmed = true,
            calculateNutritionAutomatically = true,
            steps = new[] { new { description = "Mix", ingredients = new[] { new { productId, amount } } } },
        };

        await CheckAsync("meals", Meal, new { date, mealType = "Breakfast", comment = "Edited" });
        await CheckAsync("recipes", Recipe, new { comment = "Edited", calculateNutritionAutomatically = true });

        async Task CheckAsync(string collection, Func<double, object> form, object textOnly) {
            client.DefaultRequestHeaders.Remove("Idempotency-Key");
            client.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString("N"));
            string route = $"/api/v1/{collection}";
            using HttpResponseMessage created = await client.PostAsJsonAsync(route, form(100));
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            JsonElement initial = await created.Content.ReadFromJsonAsync<JsonElement>();
            route += $"/{initial.GetProperty("id").GetGuid()}";
            string original = Revision(initial);
            Assert.Equal(original, Revision(await client.GetFromJsonAsync<JsonElement>(route)));
            using HttpResponseMessage missing = await client.PatchAsJsonAsync(route, form(200));
            Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);

            string previousRoute = $"{route}?expectedRevision={original}";
            using HttpResponseMessage corrected = await client.PatchAsJsonAsync(previousRoute, form(200));
            Assert.Equal(HttpStatusCode.OK, corrected.StatusCode);
            string current = Revision(await corrected.Content.ReadFromJsonAsync<JsonElement>());
            Assert.NotEqual(original, current, StringComparer.Ordinal);
            using HttpResponseMessage stale = await client.PatchAsJsonAsync(previousRoute, form(100));
            Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
            using HttpResponseMessage edited = await client.PatchAsJsonAsync($"{route}?expectedRevision={current}", textOnly);
            Assert.Equal(HttpStatusCode.OK, edited.StatusCode);
            JsonElement actual = await client.GetFromJsonAsync<JsonElement>(route);
            Assert.Equal("Edited", actual.GetProperty("comment").GetString());
            Assert.Equal(300, actual.GetProperty("totalCalories").GetDouble());
            JsonElement item = collection is "meals"
                ? actual.GetProperty("items")[0]
                : actual.GetProperty("steps")[0].GetProperty("ingredients")[0];
            Assert.Equal(200, item.GetProperty("amount").GetDouble());
        }
    }

    private static string Revision(JsonElement entity) => entity.GetProperty("revision").GetString()!;

    private static async Task AssertRejectedAsync(HttpClient client, string path, string revision) {
        using HttpResponseMessage missing = await client.DeleteAsync(path);
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
        using HttpResponseMessage stale = await client.DeleteAsync($"{path}?expectedRevision={revision}");
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
    }

    private static User CreateUser(FoodDiaryDbContext db) {
        var user = User.Create($"replacement-{Guid.NewGuid():N}@example.com", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        db.Users.Add(user);
        return user;
    }

    private HttpClient CreateClient(User user) {
        HttpClient client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, user.Id.Value.ToString());
        return client;
    }
}
