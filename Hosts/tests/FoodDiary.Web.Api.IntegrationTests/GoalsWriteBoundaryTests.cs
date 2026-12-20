using System.Globalization;
using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Enums;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class GoalsWriteBoundaryTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    private const string Goals = "/api/v1/goals";
    private const string Profile = "/api/v1/users/info";
    private const string Weight = "/api/v1/users/desired-weight";
    private const string Waist = "/api/v1/users/desired-waist";

    [RequiresDockerFact]
    public async Task StaleEditor_CannotCancelReplacementOrChangeHistoryAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = CreateUser();
        user.StartWeightGoal(70, 80, DateTime.UtcNow.AddDays(-1));
        user.StartWaistGoal(85, 95, DateTime.UtcNow.AddDays(-1));
        db.Users.Add(user);
        await db.SaveChangesAsync();
        using HttpClient client = Client(user);
        string oldPlan = await EditorRoute.ForCurrentAsync(client, Goals);
        string oldWeight = await EditorRoute.ForCurrentAsync(client, Weight);
        string oldWaist = await EditorRoute.ForCurrentAsync(client, Waist);
        var clear = new { desiredWeightKg = (double?)null, desiredWaistCm = (double?)null, waterGoal = 500 };
        using HttpResponseMessage replaced = await client.PatchAsJsonAsync(oldPlan, new { desiredWeightKg = 74, desiredWaistCm = 88, waterGoal = 2100 });
        replaced.EnsureSuccessStatusCode();

        using HttpResponseMessage stalePlan = await client.PatchAsJsonAsync(oldPlan, clear);
        using HttpResponseMessage staleWeight = await client.PutAsJsonAsync(oldWeight, new { desiredWeightKg = (double?)null });
        using HttpResponseMessage staleWaist = await client.PutAsJsonAsync(oldWaist, new { desiredWaistCm = (double?)null });
        Assert.Equal(HttpStatusCode.Conflict, stalePlan.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, staleWeight.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, staleWaist.StatusCode);
        using HttpResponseMessage waterOnly = await client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(client, Goals), new { waterGoal = 2400 });
        waterOnly.EnsureSuccessStatusCode();
        JsonElement current = await client.GetFromJsonAsync<JsonElement>(Goals);
        Assert.Equal(74, current.GetProperty("desiredWeightKg").GetDouble());
        Assert.Equal(88, current.GetProperty("desiredWaistCm").GetDouble());
        Assert.Equal(74, (await db.WeightGoals.AsNoTracking().SingleAsync(goal => goal.UserId == user.Id && goal.Status == WeightGoalStatus.Active)).TargetWeightKg);
        Assert.Equal(88, (await db.WaistGoals.AsNoTracking().SingleAsync(goal => goal.UserId == user.Id && goal.Status == WaistGoalStatus.Active)).TargetWaistCm);
        Assert.False(await db.WeightGoals.AnyAsync(goal => goal.UserId == user.Id && goal.Status == WeightGoalStatus.Cancelled));
        Assert.False(await db.WaistGoals.AnyAsync(goal => goal.UserId == user.Id && goal.Status == WaistGoalStatus.Cancelled));

        using HttpResponseMessage cleared = await client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(client, Goals), clear);
        cleared.EnsureSuccessStatusCode();
        JsonElement result = await client.GetFromJsonAsync<JsonElement>(Goals);
        Assert.Equal(JsonValueKind.Null, result.GetProperty("desiredWeightKg").ValueKind);
        Assert.Equal(JsonValueKind.Null, result.GetProperty("desiredWaistCm").ValueKind);
        Assert.Equal(500, result.GetProperty("waterGoal").GetDouble());
        Assert.True(await db.WeightGoals.AnyAsync(goal => goal.UserId == user.Id && goal.Status == WeightGoalStatus.Cancelled));
        Assert.True(await db.WaistGoals.AnyAsync(goal => goal.UserId == user.Id && goal.Status == WaistGoalStatus.Cancelled));
    }

    [RequiresDockerTheory]
    [InlineData(Weight, "desiredWeightKg")]
    [InlineData(Waist, "desiredWaistCm")]
    public async Task Put_RequiresBothARevisionAndAnExplicitTargetAsync(string route, string field) {
        using HttpClient client = await CreateClientAsync();
        var value = new Dictionary<string, double?>(StringComparer.Ordinal) { [field] = 70 };
        using HttpResponseMessage noRevision = await client.PutAsJsonAsync(route, value);
        Assert.Equal(HttpStatusCode.BadRequest, noRevision.StatusCode);
        using HttpResponseMessage created = await client.PutAsJsonAsync(await EditorRoute.ForCurrentAsync(client, route), value);
        created.EnsureSuccessStatusCode();
        string current = await EditorRoute.ForCurrentAsync(client, route);
        using HttpResponseMessage empty = await client.PutAsJsonAsync(current, new { });
        Assert.Equal(HttpStatusCode.BadRequest, empty.StatusCode);
        Assert.Equal(70, (await client.GetFromJsonAsync<JsonElement>(route)).GetProperty(field).GetDouble());
        value[field] = null;
        using HttpResponseMessage cleared = await client.PutAsJsonAsync(current, value);
        cleared.EnsureSuccessStatusCode();
        Assert.Equal(JsonValueKind.Null, (await client.GetFromJsonAsync<JsonElement>(route)).GetProperty(field).ValueKind);
    }

    [RequiresDockerFact]
    public async Task ProfileAndGoals_UseOneWaterTargetAndRejectStaleAliasesAsync() {
        using HttpClient client = await CreateClientAsync();
        string? first = (await client.GetFromJsonAsync<JsonElement>(Profile)).GetProperty("goalsRevision").GetString();
        using HttpResponseMessage profile = await client.PatchAsJsonAsync(Profile, new { hydrationGoal = 2000, expectedGoalsRevision = first });
        profile.EnsureSuccessStatusCode();
        Assert.Equal(2000, (await client.GetFromJsonAsync<JsonElement>(Goals)).GetProperty("waterGoal").GetDouble());
        using HttpResponseMessage goals = await client.PatchAsJsonAsync(await EditorRoute.ForCurrentAsync(client, Goals), new { waterGoal = 2500 });
        goals.EnsureSuccessStatusCode();
        using HttpResponseMessage stale = await client.PatchAsJsonAsync(Profile, new { hydrationGoal = 1800, expectedGoalsRevision = first });
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        JsonElement current = await client.GetFromJsonAsync<JsonElement>(Profile);
        Assert.Equal(2500, current.GetProperty("hydrationGoal").GetDouble());
        Assert.Equal(2500, current.GetProperty("waterGoal").GetDouble());
        string today = DateTime.UtcNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        JsonElement dashboard = await client.GetFromJsonAsync<JsonElement>($"/api/v1/dashboard?date={today}&timeZoneId=UTC&locale=en");
        Assert.Equal(2500, dashboard.GetProperty("hydration").GetProperty("goalMl").GetDouble());
        var clear = new { hydrationGoal = (double?)null, expectedGoalsRevision = current.GetProperty("goalsRevision").GetString() };
        using HttpResponseMessage cleared = await client.PatchAsJsonAsync(Profile, clear);
        cleared.EnsureSuccessStatusCode();
        Assert.Equal(JsonValueKind.Null, (await client.GetFromJsonAsync<JsonElement>(Goals)).GetProperty("waterGoal").ValueKind);
    }

    [RequiresDockerFact]
    public async Task InvalidProfileFields_ReturnBadRequestAndPreserveTheAccountAsync() {
        using HttpClient client = await CreateClientAsync();
        JsonElement before = await client.GetFromJsonAsync<JsonElement>(Profile);
        using HttpResponseMessage future = await client.PatchAsJsonAsync(Profile, new { firstName = "Changed", birthDate = DateTime.UtcNow.AddDays(2) });
        using HttpResponseMessage negative = await client.PatchAsJsonAsync(Profile, new {
            firstName = "Changed",
            hydrationGoal = -1,
            expectedGoalsRevision = before.GetProperty("goalsRevision").GetString(),
        });
        Assert.Equal(HttpStatusCode.BadRequest, future.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, negative.StatusCode);
        JsonElement after = await client.GetFromJsonAsync<JsonElement>(Profile);
        Assert.Equal(before.GetProperty("firstName").GetString(), after.GetProperty("firstName").GetString());
        Assert.Equal(before.GetProperty("goalsRevision").GetString(), after.GetProperty("goalsRevision").GetString());
    }

    private async Task<HttpClient> CreateClientAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = CreateUser();
        db.Users.Add(user);
        await db.SaveChangesAsync();
        return Client(user);
    }

    private static User CreateUser() {
        var user = User.Create($"goal-editor-{Guid.NewGuid():N}@example.test", "hash");
        user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        return user;
    }

    private HttpClient Client(User user) {
        HttpClient client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, user.Id.Value.ToString());
        return client;
    }
}
