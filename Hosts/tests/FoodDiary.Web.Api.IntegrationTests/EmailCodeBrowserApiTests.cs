using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class EmailCodeBrowserApiTests(ApiWebApplicationFactory factory) : IClassFixture<ApiWebApplicationFactory> {
    private const string RequestRoute = "/api/v1/auth/email-code/request";
    private const string LoginRoute = "/api/v1/auth/email-code/login";

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ExistingAccountOnly_DoesNotIssueOrRedeemRegistrationCodes(bool telegram) {
        using HttpClient client = Browser();
        if (telegram) {
            client.DefaultRequestHeaders.Add("X-FoodDiary-Client", "telegram");
        }
        string email = NewEmail();
        using HttpResponseMessage request = await client.PostAsJsonAsync(RequestRoute, new { email, existingAccountOnly = true });
        Assert.Equal(HttpStatusCode.NoContent, request.StatusCode);
        Assert.Throws<InvalidOperationException>(() => factory.EmailSender.GetRequiredEmailLoginCodeMessage(email));

        using HttpClient registration = Browser();
        EmailLoginCodeMessage message = await RequestAsync(registration, email);
        using HttpResponseMessage rejected = await client.PostAsJsonAsync(LoginRoute, new { email, message.Code, existingAccountOnly = true });
        Assert.Equal(HttpStatusCode.Unauthorized, rejected.StatusCode);
        Assert.False(rejected.Headers.Contains("Set-Cookie"));

        // The ordinary registration flow must remain available for the same address.
        using HttpResponseMessage created = await registration.PostAsJsonAsync(LoginRoute, new { email, message.Code });
        created.EnsureSuccessStatusCode();
        JsonElement account = (await created.Content.ReadFromJsonAsync<JsonElement>())["user"];
        Assert.Equal(email, account["email"].GetString());
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ExistingAccountOnly_UsesTheConfirmedDiaryAndRequestedTransport(bool telegram) {
        using HttpClient owner = Browser();
        string email = NewEmail();
        using HttpResponseMessage registered = await owner.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterHttpRequest(email, "Password123!", "en"));
        registered.EnsureSuccessStatusCode();
        Guid id = (await registered.Content.ReadFromJsonAsync<JsonElement>())["user"]["id"].GetGuid();
        using HttpResponseMessage confirm = await owner.PostAsJsonAsync("/api/v1/auth/verify-email",
            new { UserId = id, Token = factory.EmailSender.GetRequiredEmailVerificationToken(email) });
        confirm.EnsureSuccessStatusCode();

        using HttpClient client = Browser();
        if (telegram) {
            client.DefaultRequestHeaders.Add("X-FoodDiary-Client", "telegram");
        }
        using HttpResponseMessage request = await client.PostAsJsonAsync(RequestRoute, new { email, existingAccountOnly = true });
        Assert.Equal(HttpStatusCode.NoContent, request.StatusCode);
        EmailLoginCodeMessage message = factory.EmailSender.GetRequiredEmailLoginCodeMessage(email);
        if (telegram) {
            using HttpResponseMessage missingFlag = await client.PostAsJsonAsync(LoginRoute, new { email, message.Code });
            Assert.Equal(HttpStatusCode.Unauthorized, missingFlag.StatusCode);
        }
        using HttpResponseMessage login = await client.PostAsJsonAsync(LoginRoute, new { email, message.Code, existingAccountOnly = true });
        login.EnsureSuccessStatusCode();
        JsonElement body = await login.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Multiple(
            () => Assert.Equal(id, body["user"]["id"].GetGuid()),
            () => Assert.Equal(telegram, body.TryGetProperty("accessToken", out JsonElement token) && !string.IsNullOrEmpty(token.GetString())),
            () => Assert.False(body.TryGetProperty("refreshToken", out _)));
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Identity.Application.Authentication.Commands.RequestEmailLoginCode.RequestEmailLoginCodeCommand")]
    public async Task NewMailbox_RequiresProofAndIssuesOneOrdinaryRememberedBrowserSession() {
        using HttpClient browser = Browser();
        string email = NewEmail();
        EmailLoginCodeMessage message = await RequestAsync(browser, email.ToUpperInvariant());
        Assert.Matches("^[0-9]{6}$", message.Code);
        Assert.Equal("ru", message.Language);
        Assert.Equal(10, message.LifetimeMinutes);

        EmailLoginCodeMessage duplicate = await RequestAsync(browser, email);
        Assert.Equal(message.DeliveryId, duplicate.DeliveryId);
        var request = new EmailCodeLoginHttpRequest(email, message.Code, RememberMe: true);
        using HttpResponseMessage wrongMailbox = await browser.PostAsJsonAsync(LoginRoute, request with { Email = NewEmail() });
        Assert.Equal(HttpStatusCode.Unauthorized, wrongMailbox.StatusCode);
        using HttpResponseMessage mismatch = await browser.PostAsJsonAsync(LoginRoute, request with { ExpectedUserId = Guid.NewGuid() });
        Assert.Equal(HttpStatusCode.Forbidden, mismatch.StatusCode);
        using HttpResponseMessage login = await browser.PostAsJsonAsync(LoginRoute, request);
        login.EnsureSuccessStatusCode();
        JsonElement body = await login.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Multiple(
            () => Assert.Equal(email, body["user"]["email"].GetString()),
            () => Assert.True(body["user"]["isEmailConfirmed"].GetBoolean()),
            () => Assert.False(body["user"]["hasPassword"].GetBoolean()),
            () => Assert.True(body["rememberMe"].GetBoolean()),
            () => Assert.False(body.TryGetProperty("accessToken", out _)),
            () => Assert.False(body.TryGetProperty("refreshToken", out _)),
            () => Assert.Contains(login.Headers.GetValues("Set-Cookie"), value =>
                value.Contains("fooddiary.browser=", StringComparison.Ordinal) &&
                value.Contains("httponly", StringComparison.OrdinalIgnoreCase)));
        using HttpResponseMessage session = await browser.PostAsync("/api/v1/auth/session", content: null);
        session.EnsureSuccessStatusCode();
        using HttpResponseMessage overview = await browser.GetAsync("/api/v1/users/overview");
        overview.EnsureSuccessStatusCode();
        JsonElement profile = (await overview.Content.ReadFromJsonAsync<JsonElement>())["user"];
        Assert.Multiple(
            () => Assert.Equal(body["user"]["id"].GetGuid(), profile["id"].GetGuid()),
            () => Assert.True(profile["isEmailConfirmed"].GetBoolean()),
            () => Assert.False(profile["hasPassword"].GetBoolean()));
        using HttpResponseMessage replay = await browser.PostAsJsonAsync(LoginRoute, request);
        Assert.Equal(HttpStatusCode.Unauthorized, replay.StatusCode);
        Assert.False(replay.Headers.Contains("Set-Cookie"));
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Identity.Application.Authentication.Commands.LoginWithEmailCode.LoginWithEmailCodeCommand")]
    public async Task ConfirmedAccount_ConcurrentRedemptionReturnsSameDiaryOnce() {
        using HttpClient owner = Browser();
        string email = NewEmail();
        using HttpResponseMessage registration = await owner.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterHttpRequest(email, "Password123!", "en"));
        registration.EnsureSuccessStatusCode();
        Guid id = (await registration.Content.ReadFromJsonAsync<JsonElement>())["user"]["id"].GetGuid();
        using HttpClient browser = Browser();
        using HttpResponseMessage unconfirmed = await browser.PostAsJsonAsync(RequestRoute, new { email });
        Assert.Equal(HttpStatusCode.NoContent, unconfirmed.StatusCode);
        Assert.Throws<InvalidOperationException>(() => factory.EmailSender.GetRequiredEmailLoginCodeMessage(email));
        using HttpResponseMessage confirm = await owner.PostAsJsonAsync("/api/v1/auth/verify-email",
            new { UserId = id, Token = factory.EmailSender.GetRequiredEmailVerificationToken(email) });
        confirm.EnsureSuccessStatusCode();

        EmailLoginCodeMessage message = await RequestAsync(browser, email);
        Assert.Equal("en", message.Language);
        var proof = new EmailCodeLoginHttpRequest(email, message.Code, ExpectedUserId: id);
        using HttpClient other = Browser();
        HttpResponseMessage[] responses = await Task.WhenAll(
            browser.PostAsJsonAsync(LoginRoute, proof), other.PostAsJsonAsync(LoginRoute, proof));
        using HttpResponseMessage success = Assert.Single(responses, response => response.IsSuccessStatusCode);
        using HttpResponseMessage rejected = Assert.Single(responses, response => response.StatusCode == HttpStatusCode.Unauthorized);
        Assert.False(rejected.Headers.Contains("Set-Cookie"));
        JsonElement user = (await success.Content.ReadFromJsonAsync<JsonElement>())["user"];
        Assert.Multiple(
            () => Assert.Equal(id, user["id"].GetGuid()),
            () => Assert.True(user["hasPassword"].GetBoolean()));
    }

    [RequiresDockerFact]
    public async Task WrongCodes_ConsumeAttemptsEvenWhenRequestFailsAndNeverCreateAnAccount() {
        using HttpClient browser = Browser();
        string email = NewEmail();
        EmailLoginCodeMessage message = await RequestAsync(browser, email);
        string wrong = string.Equals(message.Code, "000000", StringComparison.Ordinal) ? "000001" : "000000";
        for (int index = 0; index < 6; index++) {
            string code = index == 5 ? message.Code : wrong;
            using HttpResponseMessage response = await browser.PostAsJsonAsync(LoginRoute, new EmailCodeLoginHttpRequest(email, code));
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
            Assert.False(response.Headers.Contains("Set-Cookie"));
            Assert.Contains("Authentication.InvalidEmailLoginCode", await response.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        }
        using HttpResponseMessage registration = await browser.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterHttpRequest(email, "Password123!", "en"));
        registration.EnsureSuccessStatusCode();
    }

    [RequiresDockerFact]
    public async Task MalformedOrNonBrowserProof_CannotRedeemCode() {
        using HttpClient browser = Browser();
        string email = NewEmail();
        EmailLoginCodeMessage message = await RequestAsync(browser, email);
        using HttpResponseMessage malformed = await browser.PostAsJsonAsync(LoginRoute, new { email, code = "abcdef" });
        Assert.Equal(HttpStatusCode.BadRequest, malformed.StatusCode);
        browser.DefaultRequestHeaders.Add("X-FoodDiary-Client", "telegram");
        using HttpResponseMessage telegram = await browser.PostAsJsonAsync(LoginRoute, new EmailCodeLoginHttpRequest(email, message.Code));
        Assert.Equal(HttpStatusCode.Unauthorized, telegram.StatusCode);
        Assert.False(telegram.Headers.Contains("Set-Cookie"));
    }

    private async Task<EmailLoginCodeMessage> RequestAsync(HttpClient client, string email) {
        using HttpResponseMessage response = await client.PostAsJsonAsync(RequestRoute, new RequestEmailLoginCodeHttpRequest(email, "ru"));
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.False(response.Headers.Contains("Set-Cookie"));
        return factory.EmailSender.GetRequiredEmailLoginCodeMessage(email);
    }

    private HttpClient Browser() => factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
    private static string NewEmail() => $"code-{Guid.NewGuid():N}@example.com";
}
