using System.Net;
using System.Text.Json;
using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class AdminAiPromptRevisionIntegrationTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    private const string Prompts = "/api/v1/admin/ai-prompts";

    [RequiresDockerFact]
    public async Task SavingStaleDraft_AfterActivationChange_DoesNotReactivateOrArchiveAnotherRevision() {
        using HttpClient client = CreateClient();
        const string route = Prompts + "/vision/en";
        using HttpResponseMessage created = await client.PutAsJsonAsync(route, new { promptText = "Initial", isActive = true });
        created.EnsureSuccessStatusCode();
        JsonElement original = await created.Content.ReadFromJsonAsync<JsonElement>();
        string revision = original.GetProperty("revision").GetString()!;
        Assert.False(string.IsNullOrWhiteSpace(revision));
        using HttpResponseMessage disabled = await client.PutAsJsonAsync(route,
            new { promptText = "Initial", isActive = false, expectedRevision = revision });
        disabled.EnsureSuccessStatusCode();
        JsonElement changed = await disabled.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(original.GetProperty("version").GetInt32(), changed.GetProperty("version").GetInt32());
        Assert.NotEqual(revision, changed.GetProperty("revision").GetString(), StringComparer.Ordinal);

        using HttpResponseMessage stale = await client.PutAsJsonAsync(route,
            new { promptText = "Late draft", isActive = true, expectedRevision = revision });
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        using HttpResponseMessage missing = await client.PutAsJsonAsync(route, new { promptText = "Unconditional", isActive = true });
        Assert.Equal(HttpStatusCode.Conflict, missing.StatusCode);

        JsonElement scenarios = await client.GetFromJsonAsync<JsonElement>(Prompts + "/scenarios");
        JsonElement template = scenarios.EnumerateArray().Single(item =>
            string.Equals(item.GetProperty("key").GetString(), "vision", StringComparison.Ordinal) &&
            string.Equals(item.GetProperty("locale").GetString(), "en", StringComparison.Ordinal)).GetProperty("template");
        Assert.False(template.GetProperty("isActive").GetBoolean());
        Assert.Equal("Initial", template.GetProperty("promptText").GetString());
        Assert.Equal(changed.GetProperty("revision").GetString(), template.GetProperty("revision").GetString());
        Assert.Single((await client.GetFromJsonAsync<JsonElement>(route + "/revisions")).EnumerateArray());

        using HttpResponseMessage refreshed = await client.PutAsJsonAsync(route,
            new { promptText = "Confirmed", isActive = true, expectedRevision = template.GetProperty("revision").GetString() });
        refreshed.EnsureSuccessStatusCode();
    }

    [RequiresDockerFact]
    public async Task ConcurrentEditsWithOneRevision_OnlyOneCommits() {
        using HttpClient client = CreateClient();
        const string route = Prompts + "/vision/ru";
        using HttpResponseMessage created = await client.PutAsJsonAsync(route, new { promptText = "Initial", isActive = true });
        created.EnsureSuccessStatusCode();
        string? expectedRevision = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("revision").GetString();
        Task<HttpResponseMessage> first = client.PutAsJsonAsync(route, new { promptText = "First", isActive = true, expectedRevision });
        Task<HttpResponseMessage> second = client.PutAsJsonAsync(route, new { promptText = "Second", isActive = true, expectedRevision });
        using HttpResponseMessage a = await first;
        using HttpResponseMessage b = await second;
        Assert.Equal([HttpStatusCode.OK, HttpStatusCode.Conflict], new[] { a.StatusCode, b.StatusCode }.Order());
        Assert.Single((await client.GetFromJsonAsync<JsonElement>(route + "/revisions")).EnumerateArray());
    }

    private HttpClient CreateClient() {
        HttpClient client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.RoleHeader, PresentationRoleNames.Admin);
        return client;
    }
}
