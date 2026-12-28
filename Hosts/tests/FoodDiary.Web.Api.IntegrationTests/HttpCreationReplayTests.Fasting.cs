using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Fasting.Presentation.Requests;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class HttpCreationReplayTests {
    [RequiresDockerFact]
    public async Task StartEarlier_SerializesCompetingStartsAndRejectsOverlapAfterEndAsync() {
        const string path = "/api/v1/fasting/start";
        var cache = new LosingCompletionStore();
        cache.RequireConcurrentPair();
        await using WebApplicationFactory<Program> host = WithCache(cache);
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User actor = await CreateUserAsync(db);
        using HttpClient client = Client(host, actor);
        DateTime now = host.Services.GetRequiredService<TimeProvider>().GetUtcNow().UtcDateTime;
        DateTime start = now.AddHours(-2);
        var request = new StartFastingHttpRequest(Protocol: "Fast16Eat8", StartedAtUtc: start);

        HttpResponseMessage[] responses = await Task.WhenAll(
            PostAsync(client, path, request, Guid.NewGuid().ToString("D")),
            PostAsync(client, path, request, Guid.NewGuid().ToString("D")));
        using HttpResponseMessage success = Assert.Single(responses, response => response.StatusCode == HttpStatusCode.OK);
        using HttpResponseMessage conflict = Assert.Single(responses, response => response.StatusCode == HttpStatusCode.Conflict);
        await AssertConflictAsync(conflict, "Fasting.AlreadyActive");
        Guid id = (await success.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        using HttpResponseMessage end = await client.PutAsync(
            $"/api/v1/fasting/end?expectedSessionId={id}&expectedDurationRevision=0", content: null);
        Assert.Equal(HttpStatusCode.OK, end.StatusCode);
        using HttpResponseMessage overlap = await PostAsync(client, path, request, Guid.NewGuid().ToString("D"));
        await AssertConflictAsync(overlap, "Fasting.StartTimeOverlap");

        JsonElement history = await client.GetFromJsonAsync<JsonElement>("/api/v1/fasting/history?page=1&limit=5");
        Assert.Equal(1, history.GetProperty("totalItems").GetInt32());
        Assert.Equal(start, history.GetProperty("data")[0].GetProperty("startedAtUtc").GetDateTime(), TimeSpan.FromMilliseconds(1));
        JsonElement overview = await client.GetFromJsonAsync<JsonElement>("/api/v1/fasting/overview");
        Assert.Equal(7, overview.GetProperty("week").GetArrayLength());
        Assert.Equal(id, overview.GetProperty("history").GetProperty("data")[0].GetProperty("id").GetGuid());
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Fasting.Application.Commands.StartFasting.StartFastingCommand")]
    public async Task StartFasting_AfterEndAndCacheLoss_ReplaysOnlyTheOriginalStartAsync() {
        const string path = "/api/v1/fasting/start";
        var cache = new LosingCompletionStore();
        await using WebApplicationFactory<Program> host = WithCache(cache);
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User actor = await CreateUserAsync(db);
        using HttpClient client = Client(host, actor);
        var body = new StartFastingHttpRequest(Protocol: "Fast16Eat8");
        string key = Guid.NewGuid().ToString("D");

        using HttpResponseMessage missing = await client.PostAsJsonAsync(path, body);
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
        Assert.Equal("Idempotency.Required", (await missing.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        Assert.False(await db.FastingPlans.AnyAsync(plan => plan.UserId == actor.Id));

        cache.LoseNextCompletion();
        using HttpResponseMessage lost = await PostAsync(client, path, body, key);
        await AssertConflictAsync(lost, "Idempotency.LeaseLost");
        Guid originalId = await db.FastingOccurrences.Where(row => row.UserId == actor.Id)
            .Select(row => row.Id.Value).SingleAsync();
        using HttpResponseMessage end = await client.PutAsync($"/api/v1/fasting/end?expectedSessionId={originalId}&expectedDurationRevision=0", content: null);
        Assert.Equal(HttpStatusCode.OK, end.StatusCode);

        using HttpResponseMessage late = await PostAsync(client, path, body, key);
        Assert.Equal(HttpStatusCode.OK, late.StatusCode);
        string? originalBody = cache.LostResponse.Body;
        Assert.NotNull(originalBody);
        using var original = JsonDocument.Parse(originalBody);
        Assert.True(JsonElement.DeepEquals(original.RootElement, await late.Content.ReadFromJsonAsync<JsonElement>()));
        using HttpResponseMessage changed = await PostAsync(client, path, body with { Protocol = "Fast36" }, key);
        await AssertConflictAsync(changed, "Idempotency.Conflict");
        using HttpResponseMessage current = await client.GetAsync("/api/v1/fasting/current");
        Assert.Equal(HttpStatusCode.NoContent, current.StatusCode);
        Assert.Equal(1, await db.FastingPlans.CountAsync(plan => plan.UserId == actor.Id));
        Assert.Equal(1, await db.FastingOccurrences.CountAsync(row => row.UserId == actor.Id));

        using HttpResponseMessage fresh = await PostAsync(client, path, body, Guid.NewGuid().ToString("D"));
        Assert.Equal(HttpStatusCode.OK, fresh.StatusCode);
        Guid freshId = (await fresh.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        Assert.NotEqual(originalId, freshId);
        using HttpResponseMessage replay = await PostAsync(client, path, body, key);
        Assert.Equal(originalId, (await replay.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid());
        JsonElement active = await client.GetFromJsonAsync<JsonElement>("/api/v1/fasting/current");
        Assert.Equal(freshId, active.GetProperty("id").GetGuid());
    }
}
