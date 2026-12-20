using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Responses;
using FoodDiary.Results;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class FacebookBrowserApiTests(ApiWebApplicationFactory factory) : IClassFixture<ApiWebApplicationFactory> {
    private const string Route = "/api/v1/auth/facebook";

    [RequiresDockerFact]
    public async Task DisabledByDefault_DoesNotInitiateLoginAsync() {
        using HttpClient browser = factory.CreateClient();
        Assert.False((await browser.GetFromJsonAsync<FacebookConfigurationHttpResponse>(Route + "/configuration"))!.Enabled);
        using HttpResponseMessage response = await browser.PostAsJsonAsync(Route + "/start", new { link = false });
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.False(response.Headers.Contains("Set-Cookie"));
    }

    [RequiresDockerFact]
    public async Task Login_RequiresTheInitiatingBrowserAndState_AndReturnsToTheSameDiaryWithoutEmailAsync() {
        IFacebookAuthProvider provider = CreateProvider();
        string email = $"facebook-{Guid.NewGuid():N}@example.com";
        var identity = new FacebookIdentityPayload("123", Guid.NewGuid().ToString("N"), email, "Alex", LastName: null);
        provider.ExchangeAsync("register", Arg.Any<CancellationToken>()).Returns(Result.Success(identity));
        provider.ExchangeAsync("return", Arg.Any<CancellationToken>()).Returns(Result.Success(identity with { Email = null }));
        await using WebApplicationFactory<Program> app = Host(provider);
        using HttpClient browser = Browser(app);
        using HttpClient other = Browser(app);
        Assert.True((await browser.GetFromJsonAsync<FacebookConfigurationHttpResponse>(Route + "/configuration"))!.Enabled);
        string state = await StartAsync(browser);
        var request = new FacebookLoginHttpRequest("register", state, RememberMe: true);
        using HttpResponseMessage wrongBrowser = await other.PostAsJsonAsync(Route, request);
        Assert.Equal(HttpStatusCode.Unauthorized, wrongBrowser.StatusCode);
        using HttpResponseMessage mismatch = await browser.PostAsJsonAsync(Route, request with { State = "other" });
        Assert.Equal(HttpStatusCode.Unauthorized, mismatch.StatusCode);
        await provider.DidNotReceiveWithAnyArgs().ExchangeAsync(default!, default);

        using HttpResponseMessage registration = await browser.PostAsJsonAsync(Route, request);
        registration.EnsureSuccessStatusCode();
        JsonElement body = await registration.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(body["user"]["isEmailConfirmed"].GetBoolean());
        Assert.False(body.TryGetProperty("accessToken", out JsonElement access) && access.ValueKind == JsonValueKind.String);
        Assert.True((await browser.GetFromJsonAsync<FacebookStatusHttpResponse>(Route + "/status"))!.Linked);
        using HttpResponseMessage replay = await browser.PostAsJsonAsync(Route, request);
        Assert.Equal(HttpStatusCode.Unauthorized, replay.StatusCode);
        await provider.Received(1).ExchangeAsync("register", Arg.Any<CancellationToken>());

        string token = factory.EmailSender.GetRequiredEmailVerificationToken(email);
        using HttpResponseMessage verification = await browser.PostAsJsonAsync("/api/v1/auth/verify-email",
            new { UserId = body["user"]["id"].GetGuid(), Token = token });
        verification.EnsureSuccessStatusCode();

        using HttpResponseMessage returning = await other.PostAsJsonAsync(Route, new FacebookLoginHttpRequest("return", await StartAsync(other)));
        returning.EnsureSuccessStatusCode();
        JsonElement second = await returning.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(body["user"]["id"].GetGuid(), second["user"]["id"].GetGuid());
        Assert.True(second["user"]["isEmailConfirmed"].GetBoolean());
    }

    [RequiresDockerFact]
    public async Task ExistingEmail_RequiresExplicitLinkFromMatchingAuthenticatedBrowserAsync() {
        string email = $"facebook-link-{Guid.NewGuid():N}@example.com";
        IFacebookAuthProvider provider = CreateProvider();
        var identity = new FacebookIdentityPayload("123", Guid.NewGuid().ToString("N"), email, FirstName: null, LastName: null);
        provider.ExchangeAsync(Arg.Any<string>(), Arg.Any<CancellationToken>()).Returns(Result.Success(identity));
        IGoogleTokenValidator google = Substitute.For<IGoogleTokenValidator>();
        google.ValidateCredentialAsync("existing", Arg.Any<CancellationToken>()).Returns(Result.Success(
            new GoogleIdentityPayload("https://accounts.google.com", email, email, FirstName: null, LastName: null, Locale: "en")));
        await using WebApplicationFactory<Program> app = Host(provider, google);
        using HttpClient owner = Browser(app);
        using HttpClient guest = Browser(app);
        using HttpResponseMessage original = await owner.PostAsJsonAsync("/api/v1/auth/google", new GoogleLoginHttpRequest("existing"));
        original.EnsureSuccessStatusCode();
        JsonElement account = await original.Content.ReadFromJsonAsync<JsonElement>();
        using HttpResponseMessage conflict = await guest.PostAsJsonAsync(Route, new FacebookLoginHttpRequest("first", await StartAsync(guest)));
        Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
        Assert.Equal("Authentication.FacebookAccountLinkRequired", (await conflict.Content.ReadFromJsonAsync<JsonElement>())["error"].GetString());
        Assert.False((await owner.GetFromJsonAsync<FacebookStatusHttpResponse>(Route + "/status"))!.Linked);

        string state = await StartAsync(owner, link: true);
        using HttpResponseMessage switchIntent = await owner.PostAsJsonAsync(Route, new FacebookLoginHttpRequest("switch", state));
        Assert.Equal(HttpStatusCode.Unauthorized, switchIntent.StatusCode);
        await provider.DidNotReceive().ExchangeAsync("switch", Arg.Any<CancellationToken>());
        using HttpResponseMessage linked = await owner.PostAsJsonAsync(Route + "/link", new FacebookLinkHttpRequest("link", state));
        linked.EnsureSuccessStatusCode();
        Assert.True((await owner.GetFromJsonAsync<FacebookStatusHttpResponse>(Route + "/status"))!.Linked);

        using HttpResponseMessage login = await guest.PostAsJsonAsync(Route, new FacebookLoginHttpRequest("second", await StartAsync(guest)));
        login.EnsureSuccessStatusCode();
        Assert.Equal(account["user"]["id"].GetGuid(), (await login.Content.ReadFromJsonAsync<JsonElement>())["user"]["id"].GetGuid());
    }

    private static IFacebookAuthProvider CreateProvider() {
        IFacebookAuthProvider provider = Substitute.For<IFacebookAuthProvider>();
        provider.IsEnabled.Returns(returnThis: true);
        provider.GetAuthorizationUrl(Arg.Any<string>()).Returns(call => $"https://www.facebook.com/dialog/oauth?state={call.Arg<string>()}");
        return provider;
    }

    private WebApplicationFactory<Program> Host(IFacebookAuthProvider provider, IGoogleTokenValidator? google = null) =>
        factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services => {
            services.Replace(ServiceDescriptor.Singleton(provider));
            if (google is not null) {
                services.Replace(ServiceDescriptor.Singleton(google));
            }
        }));

    private static HttpClient Browser(WebApplicationFactory<Program> app) =>
        app.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });

    private static async Task<string> StartAsync(HttpClient client, bool link = false) {
        using HttpResponseMessage start = await client.PostAsJsonAsync(Route + "/start", new { link });
        start.EnsureSuccessStatusCode();
        FacebookAuthorizationHttpResponse? auth = await start.Content.ReadFromJsonAsync<FacebookAuthorizationHttpResponse>();
        Assert.Contains(start.Headers.GetValues("Set-Cookie"), cookie =>
            cookie.Contains("fooddiary.facebook", StringComparison.Ordinal) && cookie.Contains("httponly", StringComparison.OrdinalIgnoreCase));
        return auth!.AuthorizationUrl.Split("state=", StringSplitOptions.None)[1];
    }
}
