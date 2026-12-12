using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using FoodDiary.Modules.Identity.Presentation.Features.Auth;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Products.Presentation.Requests;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Xunit.Abstractions;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class AuthAndProductsFlowTests(ApiWebApplicationFactory factory, ITestOutputHelper output)
    : IClassFixture<ApiWebApplicationFactory> {
    private static readonly JsonSerializerOptions JsonOptions = new() {
        PropertyNameCaseInsensitive = true,
    };

    [RequiresDockerFact]
    public async Task Register_ReturnsBrowserSessionWithoutTokens() {
        HttpClient client = factory.CreateClient();
        string email = $"api-tests-{Guid.NewGuid():N}@example.com";
        var request = new RegisterHttpRequest(email, "Password123!", "en");

        HttpResponseMessage response = await client.PostAsJsonAsync("/api/v1/auth/register", request);
        string body = await response.Content.ReadAsStringAsync();
        output.WriteLine(body);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        AuthPayload? payload = JsonSerializer.Deserialize<AuthPayload>(body, JsonOptions);
        Assert.NotNull(payload);
        Assert.False(string.IsNullOrWhiteSpace(payload.SessionId));
        Assert.False(string.IsNullOrWhiteSpace(AuthenticationResponseCookies.ReadBrowserSession(response)));
        Assert.DoesNotContain("refreshToken", body, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("accessToken", body, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(email, payload.User.Email);
    }

    [RequiresDockerFact]
    public async Task Login_WithWrongPassword_ReturnsUnauthorized() {
        HttpClient client = factory.CreateClient();
        string email = $"api-tests-{Guid.NewGuid():N}@example.com";

        HttpResponseMessage registerResponse = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new RegisterHttpRequest(email, "Password123!", "en"));
        Assert.Equal(HttpStatusCode.OK, registerResponse.StatusCode);

        HttpResponseMessage loginResponse = await client.PostAsJsonAsync(
            "/api/v1/auth/login",
            new LoginHttpRequest(email, "WrongPassword123!"));

        Assert.Equal(HttpStatusCode.Unauthorized, loginResponse.StatusCode);
    }

    [RequiresDockerFact]
    public async Task Login_WithPayloadAboveAuthenticationLimit_ReturnsPayloadTooLarge() {
        HttpClient client = factory.CreateClient();
        using var content = new StringContent(
            new string('x', AuthRequestLimits.MaxPayloadBytes + 1),
            Encoding.UTF8,
            "application/json");

        HttpResponseMessage response = await client.PostAsync("/api/v1/auth/login", content);
        ApiErrorHttpResponse? error = await response.Content.ReadFromJsonAsync<ApiErrorHttpResponse>();

        Assert.NotNull(error);
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode),
            () => Assert.Equal("Request.PayloadTooLarge", error.Error),
            () => Assert.False(string.IsNullOrWhiteSpace(error.TraceId)));
    }

    [RequiresDockerFact]
    public async Task Products_RequiresAuth_AndReturnsOkWithBrowserSession() {
        HttpClient client = factory.CreateClient();
        HttpResponseMessage anonymousResponse = await client.GetAsync("/api/v1/products");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousResponse.StatusCode);

        string email = $"api-tests-{Guid.NewGuid():N}@example.com";
        HttpResponseMessage registerResponse = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new RegisterHttpRequest(email, "Password123!", "en"));
        Assert.Equal(HttpStatusCode.OK, registerResponse.StatusCode);

        AuthPayload? authPayload = await registerResponse.Content.ReadFromJsonAsync<AuthPayload>(JsonOptions);
        Assert.NotNull(authPayload);
        Assert.False(string.IsNullOrWhiteSpace(authPayload.SessionId));

        AuthenticationResponseCookies.ApplyBrowserSession(client, AuthenticationResponseCookies.ReadBrowserSession(registerResponse));
        HttpResponseMessage authorizedResponse = await client.GetAsync("/api/v1/products");

        Assert.Equal(HttpStatusCode.OK, authorizedResponse.StatusCode);
    }

    [RequiresDockerFact]
    public async Task Products_WithBrowserCredentialAsBearer_ReturnsUnauthorized() {
        HttpClient client = factory.CreateClient();
        string email = $"api-tests-{Guid.NewGuid():N}@example.com";
        HttpResponseMessage registerResponse = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new RegisterHttpRequest(email, "Password123!", "en"));
        Assert.Equal(HttpStatusCode.OK, registerResponse.StatusCode);

        AuthPayload? authPayload = await registerResponse.Content.ReadFromJsonAsync<AuthPayload>(JsonOptions);
        Assert.NotNull(authPayload);
        Assert.False(string.IsNullOrWhiteSpace(AuthenticationResponseCookies.ReadBrowserSession(registerResponse)));

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", AuthenticationResponseCookies.ReadBrowserSession(registerResponse));
        HttpResponseMessage response = await client.GetAsync("/api/v1/products");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [RequiresDockerFact]
    public async Task UsersInfo_RequiresAuth_AndReturnsOkWithBrowserSession() {
        using HttpClient client = factory.CreateClient();
        using HttpResponseMessage anonymousResponse = await client.GetAsync("/api/v1/users/info");
        Assert.Equal(HttpStatusCode.Unauthorized, anonymousResponse.StatusCode);

        string email = $"api-tests-{Guid.NewGuid():N}@example.com";
        using HttpResponseMessage registerResponse = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new RegisterHttpRequest(email, "Password123!", "en"));
        Assert.Equal(HttpStatusCode.OK, registerResponse.StatusCode);

        AuthPayload? authPayload = await registerResponse.Content.ReadFromJsonAsync<AuthPayload>(JsonOptions);
        Assert.NotNull(authPayload);
        Assert.False(string.IsNullOrWhiteSpace(authPayload.SessionId));
        Assert.NotEqual(Guid.Empty, authPayload.User.Id);

        AuthenticationResponseCookies.ApplyBrowserSession(client, AuthenticationResponseCookies.ReadBrowserSession(registerResponse));
        using HttpResponseMessage authorizedResponse = await client.GetAsync("/api/v1/users/info");

        Assert.Equal(HttpStatusCode.OK, authorizedResponse.StatusCode);
        AuthUserPayload? profile = await authorizedResponse.Content.ReadFromJsonAsync<AuthUserPayload>(JsonOptions);
        Assert.NotNull(profile);
        Assert.Multiple(
            () => Assert.Equal(authPayload.User.Id, profile.Id),
            () => Assert.Equal(email, profile.Email));
    }

    [RequiresDockerFact]
    public async Task CreateProduct_WithIdempotencyKey_ReplaysBodyStatusAndLocationHeader() {
        HttpClient client = await CreateAuthenticatedClientAsync();
        client.DefaultRequestHeaders.Add("Idempotency-Key", $"product-{Guid.NewGuid():N}");
        var request = new CreateProductHttpRequest(
            Barcode: null,
            "Created Product",
            Brand: null,
            "Unknown",
            Category: null,
            Description: null,
            Comment: null,
            ImageUrl: null,
            ImageAssetId: null,
            "G",
            100,
            100,
            120,
            10,
            5,
            20,
            3,
            0,
            "Private");

        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/products",
            request);
        HttpResponseMessage replayResponse = await client.PostAsJsonAsync("/api/v1/products", request);

        ProductPayload? payload = await response.Content.ReadFromJsonAsync<ProductPayload>(JsonOptions);
        ProductPayload? replayPayload = await replayResponse.Content.ReadFromJsonAsync<ProductPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.NotNull(payload);
        Assert.NotNull(response.Headers.Location);
        Assert.Multiple(
            () => Assert.EndsWith($"/api/v1/Products/{payload.Id}", response.Headers.Location.ToString(), StringComparison.OrdinalIgnoreCase),
            () => Assert.Equal(HttpStatusCode.Created, replayResponse.StatusCode),
            () => Assert.Equal(payload.Id, replayPayload?.Id),
            () => Assert.Equal(response.Headers.Location, replayResponse.Headers.Location));
    }

    [RequiresDockerFact]
    public async Task CreateProduct_WithInvalidProductType_ReturnsBadRequest() {
        HttpClient client = await CreateAuthenticatedClientAsync();

        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/products",
            new CreateProductHttpRequest(
                Barcode: null,
                "Invalid Product Type",
                Brand: null,
                "NotAProductType",
                Category: null,
                Description: null,
                Comment: null,
                ImageUrl: null,
                ImageAssetId: null,
                "G",
                100,
                100,
                120,
                10,
                5,
                20,
                3,
                0,
                "Private"));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [RequiresDockerFact]
    public async Task UpdateProduct_PersistsPatchedValues() {
        HttpClient client = await CreateAuthenticatedClientAsync();
        Guid productId = await CreateProductAsync(client, "Patchable Product");

        HttpResponseMessage updateResponse = await client.PatchAsJsonAsync(
            $"/api/v1/products/{productId}",
            new UpdateProductHttpRequest(
                Barcode: null,
                ClearBarcode: false,
                Name: "Updated Product",
                Brand: "Updated Brand",
                ClearBrand: false,
                ProductType: "Other",
                Category: "Snacks",
                ClearCategory: false,
                Description: "Updated description",
                ClearDescription: false,
                Comment: "Updated comment",
                ClearComment: false,
                ImageUrl: null,
                ClearImageUrl: false,
                ImageAssetId: null,
                ClearImageAssetId: false,
                BaseUnit: "G",
                BaseAmount: 100,
                DefaultPortionAmount: 140,
                CaloriesPerBase: 150,
                ProteinsPerBase: 8,
                FatsPerBase: 5,
                CarbsPerBase: 16,
                FiberPerBase: 2,
                AlcoholPerBase: 0,
                Visibility: "Private"));
        updateResponse.EnsureSuccessStatusCode();

        HttpResponseMessage getResponse = await client.GetAsync($"/api/v1/products/{productId}");
        getResponse.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await getResponse.Content.ReadAsStringAsync());

        Assert.Equal("Updated Product", json.RootElement.GetProperty("name").GetString());
        Assert.Equal("Updated Brand", json.RootElement.GetProperty("brand").GetString());
        Assert.Equal("Updated comment", json.RootElement.GetProperty("comment").GetString());
        Assert.Equal(140, json.RootElement.GetProperty("defaultPortionAmount").GetDouble());
    }

    [RequiresDockerFact]
    public async Task UpdateProduct_WithInvalidProductType_ReturnsBadRequest() {
        HttpClient client = await CreateAuthenticatedClientAsync();
        Guid productId = await CreateProductAsync(client, "Invalid Patch Product Type");

        HttpResponseMessage updateResponse = await client.PatchAsJsonAsync(
            $"/api/v1/products/{productId}",
            new UpdateProductHttpRequest(
                Barcode: null,
                ClearBarcode: false,
                Name: null,
                Brand: null,
                ClearBrand: false,
                ProductType: "NotAProductType",
                Category: null,
                ClearCategory: false,
                Description: null,
                ClearDescription: false,
                Comment: null,
                ClearComment: false,
                ImageUrl: null,
                ClearImageUrl: false,
                ImageAssetId: null,
                ClearImageAssetId: false,
                BaseUnit: null,
                BaseAmount: null,
                DefaultPortionAmount: null,
                CaloriesPerBase: null,
                ProteinsPerBase: null,
                FatsPerBase: null,
                CarbsPerBase: null,
                FiberPerBase: null,
                AlcoholPerBase: null,
                Visibility: null));

        Assert.Equal(HttpStatusCode.BadRequest, updateResponse.StatusCode);
    }

    [RequiresDockerFact]
    public async Task DuplicateProduct_ReturnsIndependentCopy() {
        HttpClient client = await CreateAuthenticatedClientAsync();
        Guid originalId = await CreateProductAsync(client, "Original Product");

        HttpResponseMessage duplicateResponse = await client.PostAsJsonAsync($"/api/v1/products/{originalId}/duplicate", new { });
        duplicateResponse.EnsureSuccessStatusCode();
        ProductPayload? duplicate = await duplicateResponse.Content.ReadFromJsonAsync<ProductPayload>(JsonOptions);

        Assert.NotNull(duplicate);
        Assert.NotEqual(originalId, duplicate.Id);

        HttpResponseMessage duplicateGetResponse = await client.GetAsync($"/api/v1/products/{duplicate.Id}");
        duplicateGetResponse.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await duplicateGetResponse.Content.ReadAsStringAsync());

        Assert.Equal("Original Product", json.RootElement.GetProperty("name").GetString());
    }

    [RequiresDockerFact]
    public async Task DeleteProduct_RemovesItFromSubsequentRead() {
        HttpClient client = await CreateAuthenticatedClientAsync();
        Guid productId = await CreateProductAsync(client, "Delete Me");

        HttpResponseMessage deleteResponse = await client.DeleteAsync($"/api/v1/products/{productId}");
        HttpResponseMessage getResponse = await client.GetAsync($"/api/v1/products/{productId}");

        Assert.Equal(HttpStatusCode.NoContent, deleteResponse.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, getResponse.StatusCode);
    }

    private async Task<HttpClient> CreateAuthenticatedClientAsync() {
        HttpClient client = factory.CreateClient();
        string email = $"api-tests-{Guid.NewGuid():N}@example.com";
        HttpResponseMessage registerResponse = await client.PostAsJsonAsync(
            "/api/v1/auth/register",
            new RegisterHttpRequest(email, "Password123!", "en")).ConfigureAwait(false);
        registerResponse.EnsureSuccessStatusCode();

        AuthPayload? authPayload = await registerResponse.Content.ReadFromJsonAsync<AuthPayload>(JsonOptions).ConfigureAwait(false);
        Assert.NotNull(authPayload);
        AuthenticationResponseCookies.ApplyBrowserSession(client, AuthenticationResponseCookies.ReadBrowserSession(registerResponse));
        return client;
    }

    private static async Task<Guid> CreateProductAsync(HttpClient client, string name) {
        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/products",
            new CreateProductHttpRequest(
                Barcode: null,
                name,
                Brand: null,
                "Unknown",
                Category: null,
                Description: null,
                Comment: null,
                ImageUrl: null,
                ImageAssetId: null,
                "G",
                100,
                100,
                120,
                10,
                5,
                20,
                3,
                0,
                "Private")).ConfigureAwait(false);
        response.EnsureSuccessStatusCode();

        ProductPayload? payload = await response.Content.ReadFromJsonAsync<ProductPayload>(JsonOptions).ConfigureAwait(false);
        Assert.NotNull(payload);
        return payload.Id;
    }

    [ExcludeFromCodeCoverage]
    private sealed record AuthPayload(string SessionId, string RefreshToken, AuthUserPayload User);

    [ExcludeFromCodeCoverage]
    private sealed record AuthUserPayload(Guid Id, string Email);

    [ExcludeFromCodeCoverage]
    private sealed record ProductPayload(Guid Id);
}
