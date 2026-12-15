using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using FoodDiary.Modules.Ai.Presentation.Models;
using FoodDiary.Modules.Ai.Presentation.Requests;
using FoodDiary.Modules.Billing.Presentation;
using FoodDiary.Modules.Images.Presentation.Requests;
using FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Requests;
using FoodDiary.Modules.Users.Presentation.Requests;
using FoodDiary.Modules.Usda.Presentation;
using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Server.Kestrel.Core;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class PresentationBoundaryIntegrationTests {
    [RequiresDockerFact]
    public async Task CreateShoppingList_WithNameOverDomainLimit_ReturnsValidationErrorInsteadOfServerError() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/shopping-lists",
            new CreateShoppingListHttpRequest(new string('x', 129)));
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Validation.Invalid", payload.Error);
    }

    [RequiresDockerFact]
    public async Task CreateShoppingList_WithPayloadAboveRichWriteLimit_ReturnsPayloadTooLarge() {
        HttpClient client = testAuthFactory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());
        using var content = new ByteArrayContent(new byte[PresentationRequestLimits.RichWritePayloadBytes + 1]);
        content.Headers.ContentType = new MediaTypeHeaderValue("application/json");

        HttpResponseMessage response = await client.PostAsync("/api/v1/shopping-lists", content);
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Request.PayloadTooLarge", payload.Error);
    }

    [RequiresDockerFact]
    public async Task ExportDiary_WithDateThatOverflowsDisplayOffset_ReturnsValidationErrorInsteadOfServerError() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);
        string maximumDate = Uri.EscapeDataString("9999-12-31T23:59:59.9999999Z");

        HttpResponseMessage response = await client.GetAsync(
            $"/api/v1/export/diary?dateFrom={maximumDate}&dateTo={maximumDate}&timeZoneOffsetMinutes=840");
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Validation.Invalid", payload.Error);
    }

    [RequiresDockerFact]
    public async Task BillingWebhook_WithOversizedProvider_IsRejectedAtTransportBoundary() {
        HttpClient client = apiFactory.CreateClient();
        string provider = new('p', BillingWebhookRequestLimits.MaximumProviderLength + 1);

        HttpResponseMessage response = await client.PostAsJsonAsync(
            $"/api/v1/billing/webhooks/{provider}",
            new { Event = "ignored" });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [RequiresDockerFact]
    public async Task UsdaSearch_WithOversizedSearch_IsRejectedBeforeProviderCall() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);
        string search = new('s', UsdaRequestLimits.MaximumSearchLength + 1);

        HttpResponseMessage response = await client.GetAsync(
            $"/api/v1/usda/foods?search={Uri.EscapeDataString(search)}&limit=20");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [RequiresDockerFact]
    public async Task RetrySensitiveWrite_WithoutIdempotencyKey_IsRejectedBeforeHandler() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/hydrations",
            new { TimestampUtc = DateTime.UtcNow, AmountMl = 250 });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [RequiresDockerFact]
    public async Task CreateRecipe_WithInvalidBody_ReturnsValidationErrorContract() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage response = await client.PostAsJsonAsync("/api/v1/recipes", new { });
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Validation.Invalid", payload.Error);
        Assert.NotNull(payload.Errors);
        Assert.Contains(payload.Errors.Keys, key => string.Equals(key, "name", StringComparison.Ordinal));
    }

    [RequiresDockerFact]
    public async Task ImageUploadUrl_WithInvalidPayload_ReturnsImageValidationContract() {
        HttpClient client = testAuthFactory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());

        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/images/upload-url",
            new GetImageUploadUrlHttpRequest("photo.txt", "text/plain", 128));
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Image.InvalidData", payload.Error);
        Assert.Equal("Unsupported content type: text/plain.", payload.Message);
    }

    [RequiresDockerFact]
    public async Task DeleteImageAsset_AfterUploadUrl_ReturnsNoContent() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage uploadResponse = await client.PostAsJsonAsync(
            "/api/v1/images/upload-url",
            new GetImageUploadUrlHttpRequest("photo.jpg", "image/jpeg", 1024));
        uploadResponse.EnsureSuccessStatusCode();

        using var uploadJson = JsonDocument.Parse(await uploadResponse.Content.ReadAsStringAsync());
        Guid assetId = uploadJson.RootElement.GetProperty("assetId").GetGuid();

        HttpResponseMessage deleteResponse = await client.DeleteAsync($"/api/v1/images/{assetId}");

        Assert.Equal(HttpStatusCode.NoContent, deleteResponse.StatusCode);
    }

    [RequiresDockerFact]
    public async Task DeleteImageAsset_WithMissingAsset_ReturnsNotFoundContract() {
        HttpClient client = testAuthFactory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());

        var missingAssetId = Guid.Parse("22222222-2222-2222-2222-222222222222");
        HttpResponseMessage response = await client.DeleteAsync($"/api/v1/images/{missingAssetId}");
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Image.NotFound", payload.Error);
    }

    [RequiresDockerFact]
    public async Task AiNutrition_WithEmptyItems_ReturnsValidationContract() {
        HttpClient client = testAuthFactory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.RoleHeader, PresentationRoleNames.Premium);
        client.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString());

        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/ai/food/nutrition",
            new FoodNutritionHttpRequest([]));
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Validation.Required", payload.Error);
        Assert.NotNull(payload.Errors);
        Assert.Contains(payload.Errors.Keys, key => string.Equals(key, "items", StringComparison.Ordinal));
    }

    [RequiresDockerFact]
    public async Task AiNutrition_WithoutIdempotencyKey_ReturnsRequiredContract() {
        HttpClient client = testAuthFactory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.RoleHeader, PresentationRoleNames.Premium);

        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/ai/food/nutrition",
            new FoodNutritionHttpRequest([
                new FoodVisionItemHttpModel("egg", "egg", 2, "pcs", 0.9m),
            ]));
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Idempotency.Required", payload.Error);
    }

    [RequiresDockerFact]
    public async Task Statistics_WithInvalidDateRangeQuery_ReturnsValidationErrorContract() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage response = await client.GetAsync("/api/v1/statistics?dateFrom=invalid&dateTo=invalid");
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Validation.Invalid", payload.Error);
        Assert.NotNull(payload.Errors);
        Assert.Contains(payload.Errors.Keys, key => string.Equals(key, "dateFrom", StringComparison.Ordinal));
        Assert.Contains(payload.Errors.Keys, key => string.Equals(key, "dateTo", StringComparison.Ordinal));
    }

    [RequiresDockerFact]
    public async Task Exercises_WithReversedDateRange_ReturnsValidationErrorContract() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage response = await client.GetAsync(
            "/api/v1/exercises?dateFrom=2026-08-20T00:00:00Z&dateTo=2026-08-19T00:00:00Z");
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Validation.Invalid", payload.Error);
        Assert.NotNull(payload.Errors);
        Assert.Contains(payload.Errors.Keys, key => string.Equals(key, "dateFrom", StringComparison.OrdinalIgnoreCase));
    }

    [RequiresDockerFact]
    public async Task Products_WithOversizedSearch_ReturnsValidationErrorContract() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);
        string search = new('s', PresentationQueryLimits.MaximumSearchLength + 1);

        HttpResponseMessage response = await client.GetAsync(
            $"/api/v1/products?search={Uri.EscapeDataString(search)}");
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Validation.Invalid", payload.Error);
        Assert.NotNull(payload.Errors);
        Assert.Contains(payload.Errors.Keys, key => string.Equals(key, "search", StringComparison.OrdinalIgnoreCase));
    }

    [RequiresDockerTheory]
    [InlineData("/api/v1/weight-entries?sort=sideways", "sort")]
    [InlineData("/api/v1/waist-entries?sort=sideways", "sort")]
    [InlineData("/api/v1/lessons?category=unknown", "category")]
    [InlineData("/api/v1/lessons?difficulty=unknown", "difficulty")]
    [InlineData("/api/v1/lessons?sort=unknown", "sort")]
    [InlineData("/api/v1/recipes/explore?sortBy=unknown", "sortBy")]
    public async Task ClosedSetQueries_WithUnknownValue_ReturnValidationErrorContract(
        string requestUri,
        string expectedErrorKey) {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage response = await client.GetAsync(requestUri);
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Validation.Invalid", payload.Error);
        Assert.NotNull(payload.Errors);
        Assert.Contains(payload.Errors.Keys, key => string.Equals(key, expectedErrorKey, StringComparison.OrdinalIgnoreCase));
    }

    [RequiresDockerFact]
    public async Task UpdateDesiredWeight_WithInvalidValue_ReturnsValidationErrorContract() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);
        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);

        HttpResponseMessage response = await client.PutAsJsonAsync(
            await EditorRoute.ForCurrentAsync(client, "/api/v1/users/desired-weight"),
            new UpdateDesiredWeightHttpRequest(-1));
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Validation.Invalid", payload.Error);
        Assert.NotNull(payload.Errors);
        Assert.Contains(payload.Errors.Keys, key => string.Equals(key, "desiredWeightKg", StringComparison.Ordinal));
    }

    [RequiresDockerFact]
    public void Kestrel_DefaultRequestBodyLimit_IsOneMegabyte() {
        KestrelServerOptions options = apiFactory.Services.GetRequiredService<IOptions<KestrelServerOptions>>().Value;

        Assert.Equal(1024 * 1024, options.Limits.MaxRequestBodySize);
    }
}
