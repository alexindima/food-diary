using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Responses;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Identity.Presentation.Security;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Configuration;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection.Extensions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Results;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class BrowserSessionApiTests(ApiWebApplicationFactory factory) : IClassFixture<ApiWebApplicationFactory> {
    [RequiresDockerFact]
    public async Task AdminSso_AcceptsFreshGoogleConfirmationForTheSameAccount() {
        string email = $"google-admin-{Guid.NewGuid():N}@example.com";
        IGoogleTokenValidator validator = Substitute.For<IGoogleTokenValidator>();
        validator.ValidateCredentialAsync("admin-google-proof", Arg.Any<CancellationToken>()).Returns(Result.Success(
            new GoogleIdentityPayload("https://accounts.google.com", email, email, FirstName: null, LastName: null, Locale: "en")));
        validator.ValidateCredentialAsync("other-google-proof", Arg.Any<CancellationToken>()).Returns(Result.Success(
            new GoogleIdentityPayload("https://accounts.google.com", $"{email}-other", $"other-{email}", FirstName: null, LastName: null, Locale: "en")));
        await using WebApplicationFactory<Program> app = factory.WithWebHostBuilder(builder =>
            builder.ConfigureTestServices(services => services.Replace(ServiceDescriptor.Singleton(validator))));
        using HttpClient browser = app.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        using HttpResponseMessage initial = await browser.PostAsJsonAsync("/api/v1/auth/google", new GoogleLoginHttpRequest("admin-google-proof"));
        initial.EnsureSuccessStatusCode();
        JsonElement signedIn = await initial.Content.ReadFromJsonAsync<JsonElement>();
        var userId = new UserId(signedIn["user"]["id"].GetGuid());
        await ApiRoleSetup.SetAdminAsync(app.Services, userId);

        using HttpResponseMessage mismatch = await browser.PostAsJsonAsync("/api/v1/auth/google",
            new GoogleLoginHttpRequest("other-google-proof", ExpectedUserId: userId.Value));
        Assert.Equal(HttpStatusCode.Forbidden, mismatch.StatusCode);
        Assert.False(mismatch.Headers.Contains("Set-Cookie"));
        JsonElement failure = await mismatch.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Authentication.ReauthenticationAccountMismatch", failure.GetProperty("error").GetString());

        using HttpResponseMessage confirmed = await browser.PostAsJsonAsync("/api/v1/auth/google",
            new GoogleLoginHttpRequest("admin-google-proof", ExpectedUserId: userId.Value));
        confirmed.EnsureSuccessStatusCode();
        using HttpResponseMessage start = await browser.PostAsync("/api/v1/auth/admin-sso/start", content: null);
        start.EnsureSuccessStatusCode();
        JsonElement handoff = await start.Content.ReadFromJsonAsync<JsonElement>();
        using HttpResponseMessage exchange = await browser.PostAsJsonAsync("/api/v1/auth/admin-sso/exchange",
            new { Code = handoff.GetProperty("code").GetString() });
        exchange.EnsureSuccessStatusCode();
        using HttpResponseMessage authorized = await browser.GetAsync("/api/v1/admin/users");
        Assert.Equal(HttpStatusCode.OK, authorized.StatusCode);

        browser.DefaultRequestHeaders.Add(BrowserSessionCookieService.ClientHeader, "admin");
        using HttpResponseMessage unlinked = await browser.PostAsJsonAsync("/api/v1/auth/admin-sso/google",
            new GoogleLoginHttpRequest("other-google-proof", ExpectedUserId: userId.Value));
        JsonElement unlinkedResponse = await unlinked.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Authentication.GoogleAccountLinkRequired", unlinkedResponse.GetProperty("error").GetString());
        Assert.False(unlinked.Headers.Contains("Set-Cookie"));

        using HttpResponseMessage adminLogin = await browser.PostAsJsonAsync("/api/v1/auth/admin-sso/google",
            new GoogleLoginHttpRequest("admin-google-proof", ExpectedUserId: userId.Value));
        adminLogin.EnsureSuccessStatusCode();
        Assert.Contains("fooddiary.admin=", AuthenticationResponseCookies.ReadBrowserSession(adminLogin), StringComparison.Ordinal);
        using HttpResponseMessage restored = await browser.PostAsync("/api/v1/auth/session", content: null);
        restored.EnsureSuccessStatusCode();
    }

    [RequiresDockerFact]
    public async Task AdminPasswordConfirmation_IssuesOnlyAnAdminCookieForTheExpectedAdministrator() {
        using HttpClient browser = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        (Guid userId, string email) = await RegisterIdentityAsync(browser);
        const string route = "/api/v1/auth/admin-sso/login";
        var credentials = new LoginHttpRequest(email, "Password123!", RememberMe: true, ExpectedUserId: userId);
        using HttpResponseMessage missingContext = await browser.PostAsJsonAsync(route, credentials);
        Assert.Equal(HttpStatusCode.Forbidden, missingContext.StatusCode);

        browser.DefaultRequestHeaders.Add(BrowserSessionCookieService.ClientHeader, "admin");
        using HttpResponseMessage regularUser = await browser.PostAsJsonAsync(route, credentials);
        Assert.Equal(HttpStatusCode.Forbidden, regularUser.StatusCode);
        Assert.False(regularUser.Headers.Contains("Set-Cookie"));

        await ApiRoleSetup.SetAdminAsync(factory.Services, new UserId(userId));
        browser.DefaultRequestHeaders.Remove(BrowserSessionCookieService.ClientHeader);
        using HttpResponseMessage diaryRestored = await browser.PostAsync("/api/v1/auth/session", content: null);
        diaryRestored.EnsureSuccessStatusCode();
        JsonElement diarySession = await diaryRestored.Content.ReadFromJsonAsync<JsonElement>();
        browser.DefaultRequestHeaders.Add(BrowserSessionCookieService.ClientHeader, "admin");

        using HttpResponseMessage mismatch = await browser.PostAsJsonAsync(route, credentials with { ExpectedUserId = Guid.NewGuid() });
        Assert.Equal(HttpStatusCode.Forbidden, mismatch.StatusCode);
        Assert.False(mismatch.Headers.Contains("Set-Cookie"));

        using HttpResponseMessage signedIn = await browser.PostAsJsonAsync(route, credentials);
        signedIn.EnsureSuccessStatusCode();
        Assert.Contains("fooddiary.admin=", AuthenticationResponseCookies.ReadBrowserSession(signedIn), StringComparison.Ordinal);
        Assert.DoesNotContain(signedIn.Headers.GetValues("Set-Cookie"), cookie =>
            cookie.StartsWith(BrowserSessionCookieService.BrowserCookieName + "=", StringComparison.Ordinal));
        JsonElement session = await signedIn.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(session.GetProperty("rememberMe").GetBoolean());
        using HttpResponseMessage restored = await browser.PostAsync("/api/v1/auth/session", content: null);
        restored.EnsureSuccessStatusCode();
        using HttpResponseMessage authorized = await browser.GetAsync("/api/v1/admin/users");
        Assert.Equal(HttpStatusCode.OK, authorized.StatusCode);
        using HttpResponseMessage chainedSso = await browser.PostAsync("/api/v1/auth/admin-sso/start", content: null);
        Assert.Equal(HttpStatusCode.Forbidden, chainedSso.StatusCode);

        browser.DefaultRequestHeaders.Remove(BrowserSessionCookieService.ClientHeader);
        await AssertIdentityAsync(browser, userId);
        using HttpResponseMessage unchangedDiary = await browser.PostAsync("/api/v1/auth/session", content: null);
        unchangedDiary.EnsureSuccessStatusCode();
        JsonElement unchangedSession = await unchangedDiary.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(diarySession.GetProperty("sessionId").GetString(), unchangedSession.GetProperty("sessionId").GetString());
    }

    [RequiresDockerFact]
    public async Task CredentialQuotaExhaustion_DoesNotBlockTabRestorationOrLogout() {
        await using WebApplicationFactory<Program> isolated = factory.WithWebHostBuilder(builder =>
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>(StringComparer.Ordinal) { ["RateLimiting:PasswordLogin:PermitLimit"] = "5" })));
        using HttpClient browser = isolated.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        (_, string email) = await RegisterIdentityAsync(browser);
        for (int attempt = 0; attempt < 6; attempt++) {
            using HttpResponseMessage login = await browser.PostAsJsonAsync("/api/v1/auth/login", new LoginHttpRequest(email, "WrongPassword123!"));
            Assert.Equal(attempt < 5 ? HttpStatusCode.Unauthorized : HttpStatusCode.TooManyRequests, login.StatusCode);
        }
        for (int tab = 0; tab < 6; tab++) {
            using HttpResponseMessage restored = await browser.PostAsync("/api/v1/auth/session", content: null);
            Assert.Equal(HttpStatusCode.OK, restored.StatusCode);
        }
        using HttpResponseMessage logout = await browser.PostAsJsonAsync("/api/v1/auth/logout", new { });
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        using HttpResponseMessage denied = await browser.GetAsync("/api/v1/users/info");
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
    }

    [RequiresDockerFact]
    public async Task MiniAppSelectedLogout_ProtectsReplacementAndPreservesTheWebsiteSession() {
        using HttpClient browser = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        (Guid owner, string email) = await RegisterIdentityAsync(browser);
        browser.DefaultRequestHeaders.Add(BrowserSessionCookieService.ClientHeader, "telegram");
        string oldSession = await MiniAppLoginAsync(browser, email);
        string currentSession = await MiniAppLoginAsync(browser, email);
        browser.DefaultRequestHeaders.Add(BrowserSessionCookieService.SessionHeader, oldSession);

        using HttpResponseMessage staleLogout = await browser.PostAsJsonAsync("/api/v1/auth/logout", new { });
        Assert.Equal(HttpStatusCode.Unauthorized, staleLogout.StatusCode);
        Assert.False(staleLogout.Headers.Contains("Set-Cookie"));
        browser.DefaultRequestHeaders.Remove(BrowserSessionCookieService.SessionHeader);
        using HttpResponseMessage stillActive = await browser.PostAsJsonAsync("/api/v1/auth/refresh", new { });
        stillActive.EnsureSuccessStatusCode();
        browser.DefaultRequestHeaders.Add(BrowserSessionCookieService.SessionHeader, currentSession);
        using HttpResponseMessage selectedLogout = await browser.PostAsJsonAsync("/api/v1/auth/logout", new { });
        Assert.Equal(HttpStatusCode.NoContent, selectedLogout.StatusCode);
        browser.DefaultRequestHeaders.Remove(BrowserSessionCookieService.SessionHeader);
        using HttpResponseMessage rejectedRefresh = await browser.PostAsJsonAsync("/api/v1/auth/refresh", new { });
        // Logout removes the refresh cookie, so an empty refresh request fails input validation.
        Assert.Equal(HttpStatusCode.BadRequest, rejectedRefresh.StatusCode);

        browser.DefaultRequestHeaders.Remove(BrowserSessionCookieService.ClientHeader);
        await AssertIdentityAsync(browser, owner);
    }

    [RequiresDockerFact]
    public async Task MiniAppLogout_WithoutRefreshProof_DoesNotClaimReplacementOrClearWebsiteCookie() {
        using HttpClient browser = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        (Guid owner, _) = await RegisterIdentityAsync(browser);
        browser.DefaultRequestHeaders.Add(BrowserSessionCookieService.ClientHeader, "telegram");
        browser.DefaultRequestHeaders.Add(BrowserSessionCookieService.SessionHeader, Guid.NewGuid().ToString("D"));
        using HttpResponseMessage logout = await browser.PostAsJsonAsync("/api/v1/auth/logout", new { });
        Assert.Equal(HttpStatusCode.Unauthorized, logout.StatusCode);
        JsonElement error = await logout.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Authentication.InvalidToken", error.GetProperty("error").GetString());
        Assert.False(logout.Headers.Contains("Set-Cookie"));
        browser.DefaultRequestHeaders.Remove(BrowserSessionCookieService.ClientHeader);
        browser.DefaultRequestHeaders.Remove(BrowserSessionCookieService.SessionHeader);
        await AssertIdentityAsync(browser, owner);
    }

    private static async Task<string> MiniAppLoginAsync(HttpClient browser, string email) {
        using HttpResponseMessage login = await browser.PostAsJsonAsync("/api/v1/auth/login", new LoginHttpRequest(email, "Password123!"));
        login.EnsureSuccessStatusCode();
        JsonElement response = await login.Content.ReadFromJsonAsync<JsonElement>();
        browser.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", response.GetProperty("accessToken").GetString());
        try {
            using HttpResponseMessage listed = await browser.GetAsync("/api/v1/auth/sessions");
            listed.EnsureSuccessStatusCode();
            JsonElement sessions = await listed.Content.ReadFromJsonAsync<JsonElement>();
            JsonElement current = sessions.EnumerateArray().Single(session => session.GetProperty("isCurrent").GetBoolean());
            Assert.Equal("telegram-mini-app", current.GetProperty("sessionKind").GetString());
            return current.GetProperty("id").GetString()!;
        } finally {
            browser.DefaultRequestHeaders.Authorization = null;
        }
    }

    [RequiresDockerFact]
    public async Task ParallelRestoration_AllTabsKeepTheSameActiveSession() {
        using HttpClient browser = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        await RegisterIdentityAsync(browser);
        HttpResponseMessage[] responses = await Task.WhenAll(Enumerable.Range(0, 6)
            .Select(_ => browser.PostAsync("/api/v1/auth/session", content: null)));
        try {
            Assert.True(responses.All(response => response.StatusCode == HttpStatusCode.OK),
                "Parallel browser session restoration must succeed for every tab.");
            Assert.All(responses, response => Assert.False(response.Headers.Contains("Set-Cookie")));
        } finally {
            foreach (HttpResponseMessage response in responses) { response.Dispose(); }
        }
    }

    [RequiresDockerFact]
    public async Task ExplicitMiniAppPasswordLogin_UsesTokensWithoutFallingBackToAnOrdinaryBrowserCookie() {
        using HttpClient browser = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        (_, string email) = await RegisterIdentityAsync(browser);
        browser.DefaultRequestHeaders.Add(BrowserSessionCookieService.ClientHeader, "telegram");
        using HttpResponseMessage noToken = await browser.GetAsync("/api/v1/users/info");
        Assert.Equal(HttpStatusCode.Unauthorized, noToken.StatusCode);
        using HttpResponseMessage login = await browser.PostAsJsonAsync("/api/v1/auth/login", new LoginHttpRequest(email, "Password123!"));
        login.EnsureSuccessStatusCode();
        JsonElement payload = await login.Content.ReadFromJsonAsync<JsonElement>();
        string token = payload.GetProperty("accessToken").GetString()!;
        Assert.False(string.IsNullOrWhiteSpace(token));
        Assert.False(payload.TryGetProperty("refreshToken", out _));
        Assert.False(string.IsNullOrWhiteSpace(AuthenticationResponseCookies.ReadRefreshToken(login)));
        browser.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using HttpResponseMessage profile = await browser.GetAsync("/api/v1/users/info");
        Assert.Equal(HttpStatusCode.OK, profile.StatusCode);
    }

    [RequiresDockerFact]
    public async Task AdminSsoAndTwoImpersonationTabs_PreserveTheMainAccountAndIndependentContexts() {
        using HttpClient browser = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        using HttpClient firstTarget = factory.CreateClient();
        using HttpClient secondTarget = factory.CreateClient();
        (Guid actorId, string email) = await RegisterIdentityAsync(browser);
        (Guid firstId, _) = await RegisterIdentityAsync(firstTarget);
        (Guid secondId, _) = await RegisterIdentityAsync(secondTarget);
        await ApiRoleSetup.SetAdminAsync(factory.Services, new UserId(actorId));
        using HttpResponseMessage login = await browser.PostAsJsonAsync("/api/v1/auth/login", new LoginHttpRequest(email, "Password123!"));
        login.EnsureSuccessStatusCode();
        using HttpResponseMessage start = await browser.PostAsync("/api/v1/auth/admin-sso/start", content: null);
        start.EnsureSuccessStatusCode();
        JsonElement handoff = await start.Content.ReadFromJsonAsync<JsonElement>();
        using HttpResponseMessage exchange = await browser.PostAsJsonAsync("/api/v1/auth/admin-sso/exchange", new { Code = handoff.GetProperty("code").GetString() });
        exchange.EnsureSuccessStatusCode();
        Assert.Contains("fooddiary.admin=", AuthenticationResponseCookies.ReadBrowserSession(exchange), StringComparison.Ordinal);
        await AssertIdentityAsync(browser, actorId);

        string first = await ExchangeContextAsync(browser, firstId);
        string second = await ExchangeContextAsync(browser, secondId);
        Assert.NotEqual(first, second, StringComparer.Ordinal);
        browser.DefaultRequestHeaders.Add(BrowserSessionCookieService.ContextHeader, first);
        await AssertIdentityAsync(browser, firstId);
        browser.DefaultRequestHeaders.Remove(BrowserSessionCookieService.ContextHeader);
        browser.DefaultRequestHeaders.Add(BrowserSessionCookieService.ContextHeader, second);
        await AssertIdentityAsync(browser, secondId);
        browser.DefaultRequestHeaders.Remove(BrowserSessionCookieService.ContextHeader);
        await AssertIdentityAsync(browser, actorId);

        browser.DefaultRequestHeaders.Add(BrowserSessionCookieService.ContextHeader, first);
        using HttpResponseMessage logout = await browser.PostAsJsonAsync("/api/v1/auth/logout", new { });
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        using HttpResponseMessage expiredContext = await browser.GetAsync("/api/v1/users/info");
        Assert.Equal(HttpStatusCode.Unauthorized, expiredContext.StatusCode);
        browser.DefaultRequestHeaders.Remove(BrowserSessionCookieService.ContextHeader);
        browser.DefaultRequestHeaders.Add(BrowserSessionCookieService.ContextHeader, second);
        await AssertIdentityAsync(browser, secondId);
        browser.DefaultRequestHeaders.Remove(BrowserSessionCookieService.ContextHeader);
        await AssertIdentityAsync(browser, actorId);

        browser.DefaultRequestHeaders.Add(BrowserSessionCookieService.ClientHeader, "admin");
        using HttpResponseMessage adminLogout = await browser.PostAsJsonAsync("/api/v1/auth/logout", new { });
        Assert.Equal(HttpStatusCode.NoContent, adminLogout.StatusCode);
        using HttpResponseMessage rejectedAdmin = await browser.GetAsync("/api/v1/admin/users");
        Assert.Equal(HttpStatusCode.Unauthorized, rejectedAdmin.StatusCode);
        browser.DefaultRequestHeaders.Remove(BrowserSessionCookieService.ClientHeader);
        await AssertIdentityAsync(browser, actorId);
    }

    [RequiresDockerFact]
    public async Task TwoDevices_Coexist_AndLogoutOnlyEndsTheCurrentDevice() {
        using HttpClient computer = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        using HttpClient phone = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        string email = $"browser-devices-{Guid.NewGuid():N}@example.com";
        using HttpResponseMessage registered = await computer.PostAsJsonAsync("/api/v1/auth/register", new RegisterHttpRequest(email, "Password123!", "en"));
        registered.EnsureSuccessStatusCode();
        using var registration = JsonDocument.Parse(await registered.Content.ReadAsStringAsync());
        Assert.False(registration.RootElement.TryGetProperty("accessToken", out _));
        Assert.False(registration.RootElement.TryGetProperty("refreshToken", out _));
        Assert.False(string.IsNullOrWhiteSpace(registration.RootElement.GetProperty("sessionId").GetString()));
        string cookie = Assert.Single(registered.Headers.GetValues("Set-Cookie"), value =>
            value.StartsWith(BrowserSessionCookieService.BrowserCookieName + "=", StringComparison.Ordinal));
        Assert.Contains(BrowserSessionCookieService.BrowserCookieName + "=", cookie, StringComparison.Ordinal);
        Assert.Contains("httponly", cookie, StringComparison.OrdinalIgnoreCase);

        using HttpResponseMessage loggedIn = await phone.PostAsJsonAsync("/api/v1/auth/login", new LoginHttpRequest(email, "Password123!", RememberMe: true));
        loggedIn.EnsureSuccessStatusCode();
        using HttpResponseMessage computerInfo = await computer.GetAsync("/api/v1/users/info");
        using HttpResponseMessage phoneInfo = await phone.GetAsync("/api/v1/users/info");
        Assert.Equal(HttpStatusCode.OK, computerInfo.StatusCode);
        Assert.Equal(HttpStatusCode.OK, phoneInfo.StatusCode);
        using HttpResponseMessage logout = await computer.PostAsJsonAsync("/api/v1/auth/logout", new { });
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        using HttpResponseMessage denied = await computer.GetAsync("/api/v1/users/info");
        using HttpResponseMessage allowed = await phone.GetAsync("/api/v1/users/info");
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        Assert.Equal(HttpStatusCode.OK, allowed.StatusCode);
    }

    [RequiresDockerFact]
    public async Task CookieCannotMintBearerTokens_AndMissingCsrfHeaderCannotLogOut() {
        using HttpClient browser = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        using HttpResponseMessage registered = await browser.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterHttpRequest($"browser-csrf-{Guid.NewGuid():N}@example.com", "Password123!", "en"));
        registered.EnsureSuccessStatusCode();
        string credential = AuthenticationResponseCookies.ReadBrowserSession(registered).Split('=')[1];
        using HttpResponseMessage refresh = await browser.PostAsJsonAsync("/api/v1/auth/refresh", new RefreshTokenHttpRequest(credential));
        Assert.Equal(HttpStatusCode.Unauthorized, refresh.StatusCode);
        browser.DefaultRequestHeaders.Remove("X-Requested-With");
        using HttpResponseMessage rejected = await browser.PostAsJsonAsync("/api/v1/auth/logout", new { });
        Assert.Equal(HttpStatusCode.Forbidden, rejected.StatusCode);
        using HttpResponseMessage stillSignedIn = await browser.GetAsync("/api/v1/users/info");
        Assert.Equal(HttpStatusCode.OK, stillSignedIn.StatusCode);
    }

    [RequiresDockerFact]
    public async Task StaleTabCannotLogOutTheReplacementSession() {
        using HttpClient browser = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        using HttpResponseMessage registered = await browser.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterHttpRequest($"browser-stale-{Guid.NewGuid():N}@example.com", "Password123!", "en"));
        registered.EnsureSuccessStatusCode();
        browser.DefaultRequestHeaders.Add(BrowserSessionCookieService.SessionHeader, Guid.NewGuid().ToString("D"));
        using HttpResponseMessage rejected = await browser.PostAsJsonAsync("/api/v1/auth/logout", new { });
        Assert.Equal(HttpStatusCode.Unauthorized, rejected.StatusCode);
        browser.DefaultRequestHeaders.Remove(BrowserSessionCookieService.SessionHeader);
        using HttpResponseMessage stillSignedIn = await browser.GetAsync("/api/v1/users/info");
        Assert.Equal(HttpStatusCode.OK, stillSignedIn.StatusCode);
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Identity.Application.Authentication.Commands.RegisterPasskey.RegisterPasskeyCommand")]
    [WriteGuarantee("FoodDiary.Modules.Identity.Application.Authentication.Commands.LoginWithPasskey.LoginWithPasskeyCommand")]
    [WriteGuarantee("FoodDiary.Modules.Identity.Application.Authentication.Commands.RevokePasskey.RevokePasskeyCommand")]
    public async Task PasskeyWrites_CommitOnceAndRevokeOnlyForTheEnrolledUserAsync() {
        // Replace only the authenticator. The host still owns the transaction, challenge store and browser cookies.
        const string route = "/api/v1/auth/passkeys";
        string credential = Guid.NewGuid().ToString("N");
        IPasskeyProvider provider = Substitute.For<IPasskeyProvider>();
        provider.CreateRegistrationOptions(Arg.Any<string>(), Arg.Any<Guid>(), Arg.Any<PasskeyRegistration>(),
            Arg.Any<string>(), Arg.Any<IReadOnlyList<StoredPasskey>>()).Returns(call => new PasskeyOptions("{}", call.Arg<Guid>().ToString("D")));
        provider.CreateLoginOptions(Arg.Any<string>(), Arg.Any<Guid>()).Returns(call => new PasskeyOptions("{}", call.Arg<Guid>().ToString("D")));
        provider.ReadChallenge(Arg.Any<PasskeyProof>(), Arg.Any<PasskeyRegistration?>())
            .Returns(call => new PasskeyChallengeState(Guid.Parse(call.Arg<PasskeyProof>().State), "{}"));
        provider.VerifyRegistrationAsync(Arg.Any<PasskeyProof>(), Arg.Any<PasskeyChallengeState>(), Arg.Any<CancellationToken>())
            .Returns(new RegisteredPasskey(credential, [1, 2, 3], 0));
        provider.ReadCredentialId("{}").Returns(credential);
        provider.VerifyLoginAsync(Arg.Any<PasskeyProof>(), Arg.Any<PasskeyChallengeState>(), Arg.Any<StoredPasskey>(), Arg.Any<CancellationToken>())
            .Returns((uint?)0);

        await using WebApplicationFactory<Program> app = factory.WithWebHostBuilder(builder =>
            builder.ConfigureTestServices(services => services.Replace(ServiceDescriptor.Singleton(provider))));
        using HttpClient owner = app.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        using HttpClient other = app.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        using HttpClient fresh = app.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        (Guid userId, _) = await RegisterIdentityAsync(owner);
        await RegisterIdentityAsync(other);
        var registration = new PasskeyRegistrationHttpRequest(await OptionsAsync(owner, "register"), "{}", "Laptop");
        using HttpResponseMessage created = await owner.PostAsJsonAsync(route + "/register/verify", registration);
        Assert.Equal(HttpStatusCode.NoContent, created.StatusCode);
        using HttpResponseMessage duplicate = await owner.PostAsJsonAsync(route + "/register/verify", registration);
        Assert.Equal(HttpStatusCode.BadRequest, duplicate.StatusCode);
        PasskeyHttpResponse key = Assert.Single((await owner.GetFromJsonAsync<PasskeyHttpResponse[]>(route))!);
        Assert.Null(key.LastUsedAtUtc);
        using HttpResponseMessage foreign = await other.DeleteAsync($"{route}/{key.Id}");
        Assert.Equal(HttpStatusCode.NoContent, foreign.StatusCode);
        var assertion = new PasskeyLoginHttpRequest(await OptionsAsync(fresh, "login"), "{}");
        using HttpResponseMessage login = await fresh.PostAsJsonAsync(route + "/login/verify", assertion);
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        await AssertIdentityAsync(fresh, userId);
        using HttpResponseMessage replay = await other.PostAsJsonAsync(route + "/login/verify", assertion);
        Assert.Equal(HttpStatusCode.Unauthorized, replay.StatusCode);
        Assert.False(replay.Headers.Contains("Set-Cookie"));
        Assert.NotNull(Assert.Single((await fresh.GetFromJsonAsync<PasskeyHttpResponse[]>(route))!).LastUsedAtUtc);

        var pending = new PasskeyLoginHttpRequest(await OptionsAsync(other, "login"), "{}");
        using HttpResponseMessage removed = await fresh.DeleteAsync($"{route}/{key.Id}");
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        Assert.Empty((await owner.GetFromJsonAsync<PasskeyHttpResponse[]>(route))!);
        using HttpResponseMessage revoked = await other.PostAsJsonAsync(route + "/login/verify", pending);
        Assert.Equal(HttpStatusCode.Unauthorized, revoked.StatusCode);
        await AssertIdentityAsync(fresh, userId);

        static async Task<string> OptionsAsync(HttpClient browser, string operation) {
            using HttpResponseMessage options = await browser.PostAsync($"{route}/{operation}/options", content: null);
            options.EnsureSuccessStatusCode();
            return (await options.Content.ReadFromJsonAsync<PasskeyOptionsHttpResponse>())!.State;
        }
    }

    private static async Task<(Guid Id, string Email)> RegisterIdentityAsync(HttpClient client) {
        string email = $"browser-context-{Guid.NewGuid():N}@example.com";
        using HttpResponseMessage response = await client.PostAsJsonAsync("/api/v1/auth/register", new RegisterHttpRequest(email, "Password123!", "en"));
        response.EnsureSuccessStatusCode();
        JsonElement payload = await response.Content.ReadFromJsonAsync<JsonElement>();
        return (payload["user"]["id"].GetGuid(), email);
    }

    private static async Task<string> ExchangeContextAsync(HttpClient browser, Guid target) {
        using HttpResponseMessage start = await browser.PostAsJsonAsync($"/api/v1/admin/users/{target}/impersonation", new { Reason = "Verifying isolated support tabs" });
        start.EnsureSuccessStatusCode();
        JsonElement handoff = await start.Content.ReadFromJsonAsync<JsonElement>();
        using HttpResponseMessage exchange = await browser.PostAsJsonAsync("/api/v1/auth/impersonation/exchange", new { Code = handoff.GetProperty("code").GetString() });
        exchange.EnsureSuccessStatusCode();
        JsonElement payload = await exchange.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(payload.TryGetProperty("accessToken", out _));
        return payload.GetProperty("contextId").GetString()!;
    }

    private static async Task AssertIdentityAsync(HttpClient client, Guid expected) {
        using HttpResponseMessage response = await client.GetAsync("/api/v1/users/info");
        response.EnsureSuccessStatusCode();
        JsonElement payload = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(expected, payload.GetProperty("id").GetGuid());
    }
}
