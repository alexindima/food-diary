using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using FoodDiary.Modules.BodyMetrics.Presentation.Features.WaistEntries.Requests;
using FoodDiary.Modules.BodyMetrics.Presentation.Features.WeightEntries.Requests;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed partial class PresentationBoundaryIntegrationTests(
    ApiWebApplicationFactory apiFactory,
    TestAuthApiWebApplicationFactory testAuthFactory)
    : IClassFixture<ApiWebApplicationFactory>, IClassFixture<TestAuthApiWebApplicationFactory> {
    private static readonly JsonSerializerOptions JsonOptions = new() {
        PropertyNameCaseInsensitive = true,
    };
    private static readonly JsonSerializerOptions IndentedJsonOptions = new() {
        WriteIndented = true,
    };
    private static readonly JsonSerializerOptions ErrorSnapshotJsonOptions = new() {
        WriteIndented = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    private static readonly Guid MissingProductId = Guid.Parse("11111111-1111-1111-1111-111111111111");

    [RequiresDockerFact]
    public async Task Register_WithInvalidEmail_ReturnsValidationErrorContract() {
        HttpClient client = apiFactory.CreateClient();
        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new RegisterHttpRequest("not-an-email", "Password123!", "en"));
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Validation.Invalid", payload.Error);
        Assert.Equal("Invalid email format", payload.Message);
        Assert.NotNull(payload.Errors);
        Assert.Contains(payload.Errors.Keys, key => string.Equals(key, "email", StringComparison.Ordinal));
        await AssertErrorContractSnapshotAsync("register-invalid-email", payload);
    }

    [RequiresDockerFact]
    public async Task Register_WithDuplicateEmail_ReturnsConflictContract() {
        HttpClient client = apiFactory.CreateClient();
        string email = $"api-tests-{Guid.NewGuid():N}@example.com";

        HttpResponseMessage firstResponse = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new RegisterHttpRequest(email, "Password123!", "en"));
        firstResponse.EnsureSuccessStatusCode();
        Assert.True(firstResponse.Headers.CacheControl?.NoStore);

        HttpResponseMessage duplicateResponse = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new RegisterHttpRequest(email, "Password123!", "en"));
        ErrorPayload? payload = await duplicateResponse.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.Conflict, duplicateResponse.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Validation.Conflict", payload.Error);
        Assert.NotNull(payload.Errors);
        Assert.Contains(payload.Errors.Keys, key => string.Equals(key, "email", StringComparison.Ordinal));
        await AssertErrorContractSnapshotAsync("register-duplicate-email", payload);
    }

    [RequiresDockerFact]
    public async Task GetProductById_WithMissingProduct_ReturnsNotFoundContract() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage response = await client.GetAsync($"/api/v1/products/{MissingProductId}");
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Product.NotAccessible", payload.Error);
        await AssertErrorContractSnapshotAsync("products-missing-by-id", payload);
    }

    [RequiresDockerFact]
    public async Task CreateWeightEntry_WithDuplicateDate_ReturnsConflictContract() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        var request = new CreateWeightEntryHttpRequest(
            new DateTime(2026, 3, 25, 12, 0, 0, DateTimeKind.Utc),
            80.5);

        HttpResponseMessage firstResponse = await client.PostAsJsonAsync("/api/v1/weight-entries", request);
        Assert.Equal(HttpStatusCode.Created, firstResponse.StatusCode);

        HttpResponseMessage duplicateResponse = await client.PostAsJsonAsync("/api/v1/weight-entries", request);
        ErrorPayload? payload = await duplicateResponse.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.Conflict, duplicateResponse.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("WeightEntry.AlreadyExists", payload.Error);
        await AssertErrorContractSnapshotAsync("weight-entry-duplicate-date", payload);
    }

    [RequiresDockerFact]
    public async Task CreateWaistEntry_WithExactRetry_ReturnsExistingEntry() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        var request = new CreateWaistEntryHttpRequest(
            new DateTime(2026, 3, 25, 12, 0, 0, DateTimeKind.Utc),
            72.3);

        HttpResponseMessage firstResponse = await PostWithIdempotencyAsync(client, "/api/v1/waist-entries", request);
        HttpResponseMessage retryResponse = await PostWithIdempotencyAsync(client, "/api/v1/waist-entries", request);
        HttpResponseMessage conflictingResponse = await PostWithIdempotencyAsync(
            client,
            "/api/v1/waist-entries",
            request with { CircumferenceCm = 73.1 });
        IdPayload? firstPayload = await firstResponse.Content.ReadFromJsonAsync<IdPayload>(JsonOptions);
        IdPayload? retryPayload = await retryResponse.Content.ReadFromJsonAsync<IdPayload>(JsonOptions);
        ErrorPayload? conflictPayload = await conflictingResponse.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.Created, firstResponse.StatusCode);
        Assert.Equal(HttpStatusCode.Created, retryResponse.StatusCode);
        Assert.NotNull(firstPayload);
        Assert.NotNull(retryPayload);
        Assert.Equal(firstPayload.Id, retryPayload.Id);
        Assert.Equal(HttpStatusCode.Conflict, conflictingResponse.StatusCode);
        Assert.NotNull(conflictPayload);
        Assert.Equal("WaistEntry.AlreadyExists", conflictPayload.Error);
        await AssertErrorContractSnapshotAsync("waist-entry-duplicate-date", conflictPayload);
    }

    [RequiresDockerFact]
    public async Task ApiVersion_ReturnsConfiguredBuildMetadata() {
        await using WebApplicationFactory<Program> versionedFactory = apiFactory.WithWebHostBuilder(builder => {
            builder.ConfigureAppConfiguration((_, configBuilder) => {
                configBuilder.AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
                    ["BuildInfo:CommitSha"] = "abc123def456",
                    ["BuildInfo:ImageTag"] = "sha-abc123def456",
                });
            });
        });
        HttpClient client = versionedFactory.CreateClient();

        HttpResponseMessage response = await client.GetAsync("/internal/version");
        ApiVersionPayload? payload = await response.Content.ReadFromJsonAsync<ApiVersionPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("abc123def456", payload.CommitSha);
        Assert.Equal("sha-abc123def456", payload.ImageTag);
        Assert.Equal("Development", payload.Environment);
        Assert.False(string.IsNullOrWhiteSpace(payload.ApplicationVersion));
        Assert.True(payload.StartedAtUtc > DateTimeOffset.MinValue);
        Assert.NotNull(response.Headers.CacheControl);
        Assert.True(response.Headers.CacheControl.NoStore);
    }

    [RequiresDockerFact]
    public async Task SwaggerJson_MatchesFocusedPresentationContractSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        HttpResponseMessage response = await client.GetAsync("/swagger/v1/swagger.json");
        response.EnsureSuccessStatusCode();

        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        string actual = BuildFocusedOpenApiSnapshot(json.RootElement);
        await AssertSnapshotAsync("openapi-focused-contract.json", actual);
    }

    [RequiresDockerFact]
    public async Task SwaggerJson_MatchesAuthAdminContractSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        HttpResponseMessage response = await client.GetAsync("/swagger/v1/swagger.json");
        response.EnsureSuccessStatusCode();

        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        string actual = BuildAuthAdminOpenApiSnapshot(json.RootElement);
        await AssertSnapshotAsync("openapi-auth-admin-contract.json", actual);
    }

    [RequiresDockerFact]
    public async Task SwaggerJson_MatchesFullPresentationContractSnapshot() {
        HttpClient client = apiFactory.CreateClient();
        HttpResponseMessage response = await client.GetAsync("/swagger/v1/swagger.json");
        response.EnsureSuccessStatusCode();

        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        string actual = BuildFullOpenApiSnapshot(json.RootElement);
        await AssertSnapshotAsync("openapi-full-contract.json", actual);
        JsonElement likeNotFoundSchema = json.RootElement["paths"]["/api/v{version}/recipes/{recipeId}/likes"]["get"]
            ["responses"]["404"]["content"]["application/json"]["schema"];
        await AssertSnapshotAsync("openapi-recipe-like-not-found-schema.json",
            JsonSerializer.Serialize(likeNotFoundSchema, IndentedJsonOptions));
    }

    [RequiresDockerFact]
    public async Task UnhandledException_ReturnsStandardErrorContractWithTraceId() {
        HttpClient client = apiFactory.CreateClient();

        HttpResponseMessage response = await client.GetAsync("/test/exceptions/unhandled");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        JsonElement root = json.RootElement;

        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        Assert.Equal("Server.Unexpected", root.GetProperty("error").GetString());
        Assert.Equal("An unexpected error occurred.", root.GetProperty("message").GetString());
        Assert.True(root.TryGetProperty("traceId", out JsonElement traceIdProperty));
        Assert.False(string.IsNullOrWhiteSpace(traceIdProperty.GetString()));
    }

    private static async Task<string> RegisterAndGetBrowserSessionAsync(HttpClient client) {
        string email = $"api-tests-{Guid.NewGuid():N}@example.com";
        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new RegisterHttpRequest(email, "Password123!", "en")).ConfigureAwait(false);
        response.EnsureSuccessStatusCode();

        AuthPayload? payload = await response.Content.ReadFromJsonAsync<AuthPayload>(JsonOptions).ConfigureAwait(false);
        Assert.NotNull(payload);
        Assert.False(string.IsNullOrWhiteSpace(payload.SessionId));
        string browserSession = AuthenticationResponseCookies.ReadBrowserSession(response);
        await client.GrantHealthTrackingConsentAsync(browserSession);
        return browserSession;
    }

    private static HttpClient CreateTestUserClient(WebApplicationFactory<Program> factory, Guid userId) {
        HttpClient client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, userId.ToString("D"));
        return client;
    }

    private static async Task AssertErrorContractSnapshotAsync(string scenario, ErrorPayload payload) {
        string snapshotPath = SnapshotPathResolver.GetPath("error-contract-snapshots.json");
        JsonObject snapshotRoot = JsonNode.Parse(await File.ReadAllTextAsync(snapshotPath).ConfigureAwait(false))!.AsObject();
        string? expected = snapshotRoot[scenario]?.ToJsonString(ErrorSnapshotJsonOptions);
        string actual = JsonSerializer.Serialize(
            new ErrorContractSnapshot(payload.Error, payload.Message, payload.Errors),
            ErrorSnapshotJsonOptions);

        Assert.NotNull(expected);
        Assert.Equal(
            expected.ReplaceLineEndings("\n").TrimEnd(),
            actual.ReplaceLineEndings("\n").TrimEnd());
    }

    private static async Task<HttpResponseMessage> PostWithIdempotencyAsync<T>(
        HttpClient client,
        string requestUri,
        T payload) {
        using var request = new HttpRequestMessage(HttpMethod.Post, requestUri) {
            Content = JsonContent.Create(payload),
        };
        request.Headers.Add("Idempotency-Key", Guid.NewGuid().ToString("D"));
        return await client.SendAsync(request).ConfigureAwait(false);
    }

    internal static async Task AssertSnapshotAsync(string snapshotFileName, string actual) {
        string snapshotPath = SnapshotPathResolver.GetPath(snapshotFileName);
        if (string.Equals(Environment.GetEnvironmentVariable("UPDATE_CONTRACT_SNAPSHOTS"), "1", StringComparison.Ordinal)) {
            await File.WriteAllTextAsync(snapshotPath, actual.ReplaceLineEndings("\n")).ConfigureAwait(false);
        }

        string expected = await File.ReadAllTextAsync(snapshotPath).ConfigureAwait(false);
        Assert.Equal(
            expected.ReplaceLineEndings("\n").TrimEnd(),
            actual.ReplaceLineEndings("\n").TrimEnd());
    }

    [ExcludeFromCodeCoverage]
    private sealed record AuthPayload(string SessionId);

    [ExcludeFromCodeCoverage]
    private sealed record IdPayload(Guid Id);

    [ExcludeFromCodeCoverage]
    private sealed record ErrorPayload(string Error, string Message, string? TraceId = null, IReadOnlyDictionary<string, string[]>? Errors = null);

    [ExcludeFromCodeCoverage]
    private sealed record ErrorContractSnapshot(string Error, string Message, IReadOnlyDictionary<string, string[]>? Errors = null);

    [ExcludeFromCodeCoverage]
    private sealed record NegotiatePayload(string ConnectionId, string ConnectionToken);

    [ExcludeFromCodeCoverage]
    private sealed record ApiVersionPayload(
        string CommitSha,
        string ImageTag,
        string Environment,
        string ApplicationVersion,
        DateTimeOffset StartedAtUtc);
}
