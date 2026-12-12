using System.Net;
using FoodDiary.Modules.Ai.Presentation.Requests;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class PresentationBoundaryIntegrationTests {
    [RequiresDockerFact]
    public async Task TelegramBackupEmail_RequiresAuthenticatedUser() {
        using HttpClient client = apiFactory.CreateClient();
        using HttpResponseMessage response = await client.PostAsJsonAsync("/api/v1/auth/telegram/backup-email",
            new { Email = "backup@example.com", InitData = "signed-proof" });
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [RequiresDockerFact]
    public async Task TelegramUnlink_RequiresAuthenticatedUserEvenWithInitData() {
        using HttpClient client = apiFactory.CreateClient();
        using HttpResponseMessage response = await client.PostAsJsonAsync("/api/v1/auth/telegram/unlink", new { InitData = "signed-proof" });
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [RequiresDockerTheory]
    [InlineData("GET", "/api/v1/ai/food/recognitions")]
    [InlineData("GET", "/api/v1/ai/food/recognitions/page")]
    [InlineData("GET", "/api/v1/ai/food/recognitions/11111111-1111-1111-1111-111111111111")]
    [InlineData("POST", "/api/v1/ai/food/recognitions")]
    [InlineData("POST", "/hubs/food-recognition/negotiate?negotiateVersion=1")]
    public async Task FoodRecognition_AnonymousRequestsRequireAuthentication(string method, string path) {
        HttpClient client = testAuthFactory.CreateClient();
        using var request = new HttpRequestMessage(new HttpMethod(method), path);
        HttpResponseMessage response = await client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task MealRecognitionUndo_RequiresAuthenticatedUserId(bool authenticatedWithoutUserId) {
        HttpClient client = testAuthFactory.CreateClient();
        if (authenticatedWithoutUserId) {
            client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        }
        HttpResponseMessage response = await client.PostAsync(
            "/api/v1/meals/recognitions/11111111-1111-1111-1111-111111111111/undo", content: null);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [RequiresDockerFact]
    public async Task FoodRecognition_StartRequiresPremiumBeforeEnqueue() {
        HttpClient client = testAuthFactory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, Guid.NewGuid().ToString());
        HttpResponseMessage response = await client.PostAsJsonAsync("/api/v1/ai/food/recognitions",
            new StartFoodRecognitionHttpRequest(Guid.NewGuid(), Guid.NewGuid()));
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task HydrationOperation_RequiresAuthenticatedUserId(bool authenticatedWithoutUserId) {
        HttpClient client = testAuthFactory.CreateClient();
        if (authenticatedWithoutUserId) {
            client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        }
        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/hydrations/operations/11111111-1111-1111-1111-111111111111",
            new { TimestampUtc = DateTime.UtcNow, AmountMl = 250 });
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [RequiresDockerFact]
    public async Task UsersInfo_WithAuthenticatedPrincipalMissingUserIdClaim_ReturnsUnauthorized() {
        HttpClient client = testAuthFactory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");

        HttpResponseMessage response = await client.GetAsync("/api/v1/users/info");
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Authentication.Unauthorized", payload.Error);
        Assert.False(string.IsNullOrWhiteSpace(payload.TraceId));
    }

    [RequiresDockerFact]
    public async Task TelegramBotAuth_WithoutConfiguredSecret_ReturnsInternalServerErrorContractWithTraceId() {
        HttpClient client = apiFactory.CreateClient();

        HttpResponseMessage response = await client.PostAsJsonAsync(
            "/api/v1/auth/telegram/bot/auth",
            new TelegramBotAuthHttpRequest(123456789));
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Authentication.TelegramBotNotConfigured", payload.Error);
        Assert.False(string.IsNullOrWhiteSpace(payload.TraceId));
    }

    [RequiresDockerTheory]
    [InlineData("GET", "/api/v1/auth/telegram/bot/operations/ready")]
    [InlineData("POST", "/api/v1/auth/telegram/bot/operations")]
    [InlineData("POST", "/api/v1/auth/telegram/bot/operations/00000000-0000-0000-0000-000000000001/lease")]
    [InlineData("POST", "/api/v1/auth/telegram/bot/operations/00000000-0000-0000-0000-000000000001/checkpoint")]
    [InlineData("POST", "/api/v1/auth/telegram/bot/operations/00000000-0000-0000-0000-000000000001/resume")]
    public async Task TelegramOperations_WithoutConfiguredSecret_RejectsBeforeProcessing(string method, string path) {
        HttpClient client = apiFactory.CreateClient();
        using var request = new HttpRequestMessage(new HttpMethod(method), path) { Content = JsonContent.Create(new { }) };
        HttpResponseMessage response = await client.SendAsync(request);
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);
        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        Assert.Equal("Authentication.TelegramBotNotConfigured", payload?.Error);
    }

    [RequiresDockerFact]
    public async Task EmailVerificationHub_Negotiate_RequiresAuthentication() {
        HttpClient client = apiFactory.CreateClient();

        HttpResponseMessage response = await client.PostAsync("/hubs/email-verification/negotiate?negotiateVersion=1", content: null);
        ErrorPayload? payload = await response.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.NotNull(payload);
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode),
            () => Assert.Null(response.Headers.Location),
            () => Assert.Equal("Authentication.Unauthorized", payload.Error),
            () => Assert.Equal("Authentication is required.", payload.Message),
            () => Assert.False(string.IsNullOrWhiteSpace(payload.TraceId)));
    }

    [RequiresDockerFact]
    public async Task EmailVerificationHub_Negotiate_WithBrowserSession_ReturnsConnectionInfo() {
        HttpClient client = apiFactory.CreateClient();
        string accessToken = await RegisterAndGetBrowserSessionAsync(client);

        AuthenticationResponseCookies.ApplyBrowserSession(client, accessToken);
        HttpResponseMessage response = await client.PostAsync("/hubs/email-verification/negotiate?negotiateVersion=1", content: null);
        NegotiatePayload? payload = await response.Content.ReadFromJsonAsync<NegotiatePayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.NotNull(payload);
        Assert.False(string.IsNullOrWhiteSpace(payload.ConnectionId));
        Assert.False(string.IsNullOrWhiteSpace(payload.ConnectionToken));
    }
}
