using System.Net;
using System.Text;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Identity.Infrastructure.Providers.Authentication;
using FoodDiary.Modules.Identity.Infrastructure.Providers.Options;
using FoodDiary.Testing.Assertions;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Primitives;

namespace FoodDiary.Modules.Identity.Infrastructure.Tests.Integrations;

[ExcludeFromCodeCoverage]
public sealed class FacebookAuthProviderTests {
    private const string Secret = "test-secret+&";
    private const string Redirect = "https://app.example/auth/facebook/callback";
    private const string Code = "opaque-code+&=";
    private const string Token = """{"access_token":"opaque.test-token","token_type":"bearer"}""";

    [Fact]
    public async Task DisabledByDefault_RefusesBothOperationsWithoutSendingCredentialsAsync() {
        using var handler = new RecordingHandler();
        using var http = new HttpClient(handler);
        var provider = new FacebookAuthProvider(http, Options.Create(new FacebookAuthOptions()));

        Assert.False(provider.IsEnabled);
        Assert.Throws<InvalidOperationException>(() => provider.GetAuthorizationUrl("state"));
        ResultAssert.Failure(await provider.ExchangeAsync(Code, CancellationToken.None), IdentityErrors.FacebookUnavailable.Code);
        Assert.Empty(handler.Requests);
    }

    [Fact]
    public async Task Registration_UsesConfiguredCallbackAndAnIsolatedNonRedirectingClientAsync() {
        await using ServiceProvider services = CreateServices();
        await services.GetRequiredService<IAsyncStartupValidator>().ValidateAsync(CancellationToken.None);
        IFacebookAuthProvider provider = services.GetRequiredService<IFacebookAuthProvider>();
        Assert.True(provider.IsEnabled);
        const string state = "state+&scope=other";
        var url = new Uri(provider.GetAuthorizationUrl(state));
        Dictionary<string, StringValues> query = QueryHelpers.ParseQuery(url.Query);
        Assert.Multiple(
            () => Assert.Equal("https://www.facebook.com/v27.0/dialog/oauth", url.GetLeftPart(UriPartial.Path)),
            () => Assert.Equal(5, query.Count),
            () => Assert.Equal("12345", query["client_id"].ToString()),
            () => Assert.Equal(Redirect, query["redirect_uri"].ToString()),
            () => Assert.Equal("code", query["response_type"].ToString()),
            () => Assert.Equal("public_profile,email", query["scope"].ToString()),
            () => Assert.Equal(state, query["state"].ToString()));
        Assert.Throws<ArgumentException>(() => provider.GetAuthorizationUrl(" "));

        HttpMessageHandler handler = services.GetRequiredService<IHttpMessageHandlerFactory>().CreateHandler(nameof(IFacebookAuthProvider));
        while (handler is DelegatingHandler outer) {
            handler = outer.InnerHandler!;
        }
        HttpClientHandler transport = Assert.IsType<HttpClientHandler>(handler);
        Assert.False(transport.AllowAutoRedirect);
        Assert.False(transport.UseCookies);
    }

    [Theory]
    [InlineData("AppId", "0")]
    [InlineData("AppId", "123abc")]
    [InlineData("AppSecret", "")]
    [InlineData("AppSecret", "invalid\nsecret")]
    [InlineData("GraphVersion", "v0.0")]
    [InlineData("GraphVersion", "v27.0/..")]
    [InlineData("GraphVersion", "v27.0.1")]
    [InlineData("GraphVersion", "v27.0?token")]
    [InlineData("RedirectUri", "http://app.example/auth/facebook/callback")]
    [InlineData("RedirectUri", "https://user@app.example/auth/facebook/callback")]
    [InlineData("RedirectUri", "https://app.example/auth/facebook/callback#return")]
    [InlineData("RedirectUri", "https://app.example/auth/facebook/callback?redirect=other")]
    [InlineData("RedirectUri", "https://app.example/other")]
    public async Task EnabledMisconfiguration_FailsAtStartupWithoutExposingSecretsAsync(string key, string value) {
        await using ServiceProvider services = CreateServices(key, value);
        IAsyncStartupValidator validator = services.GetRequiredService<IAsyncStartupValidator>();
        OptionsValidationException failure = await Assert.ThrowsAsync<OptionsValidationException>(
            async () => await validator.ValidateAsync(CancellationToken.None));
        Assert.Equal(typeof(FacebookAuthOptions), failure.OptionsType);
        Assert.DoesNotContain(Secret, failure.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Exchange_UsesFormCredentialsAndSignedBearerProfileRequestAsync() {
        using var handler = new RecordingHandler {
            Profile = """{"id":"87654","email":"user@example.test","first_name":"Анна","last_name":"Иванова"}""",
        };
        using var http = new HttpClient(handler);
        FacebookIdentityPayload identity = ResultAssert.Success(await CreateProvider(http).ExchangeAsync(Code, CancellationToken.None));
        Assert.Equal(new FacebookIdentityPayload("12345", "87654", "user@example.test", "Анна", "Иванова"), identity);
        Assert.Collection(handler.Requests, exchange => {
            Assert.Equal(HttpMethod.Post, exchange.Method);
            Assert.Equal("https://graph.facebook.com/v27.0/oauth/access_token", exchange.Uri.AbsoluteUri);
            Assert.Null(exchange.Authorization);
            Dictionary<string, StringValues> form = QueryHelpers.ParseQuery(exchange.Form);
            Assert.Equal(5, form.Count);
            Assert.Equal("12345", form["client_id"].ToString());
            Assert.Equal(Secret, form["client_secret"].ToString());
            Assert.Equal(Code, form["code"].ToString());
            Assert.Equal("authorization_code", form["grant_type"].ToString());
            Assert.Equal(Redirect, form["redirect_uri"].ToString());
        }, profile => {
            Assert.Equal(HttpMethod.Get, profile.Method);
            Assert.Equal("https://graph.facebook.com/v27.0/me", profile.Uri.GetLeftPart(UriPartial.Path));
            Assert.Equal("Bearer opaque.test-token", profile.Authorization);
            Assert.Null(profile.Form);
            Dictionary<string, StringValues> query = QueryHelpers.ParseQuery(profile.Uri.Query);
            Assert.Equal(2, query.Count);
            Assert.Equal("id,email,first_name,last_name", query["fields"].ToString());
            Assert.Equal("77dccbd7b8dfdaa479a016e5132a5d7e84b23aeaf8ae39dd71cafe0986712dbd", query["appsecret_proof"].ToString());
        });
    }

    [Theory]
    [InlineData("""{"id":"87654"}""")]
    [InlineData("""{"id":"87654","email":null,"first_name":null,"last_name":" "}""")]
    public async Task Exchange_PreservesTheAppScopedIdentityWithoutOptionalProfileFieldsAsync(string profile) {
        using var handler = new RecordingHandler { Profile = profile };
        using var http = new HttpClient(handler);
        FacebookIdentityPayload identity = ResultAssert.Success(await CreateProvider(http).ExchangeAsync(Code, CancellationToken.None));
        Assert.Equal(new FacebookIdentityPayload("12345", "87654", Email: null, FirstName: null, LastName: null), identity);
    }

    [Theory]
    [InlineData("")]
    [InlineData("line\nbreak")]
    [InlineData("with space")]
    public async Task InvalidCode_DoesNotReachMetaAsync(string code) {
        using var handler = new RecordingHandler();
        using var http = new HttpClient(handler);
        FacebookAuthProvider provider = CreateProvider(http);
        ResultAssert.Failure(await provider.ExchangeAsync(code, CancellationToken.None), IdentityErrors.InvalidFacebookCredential.Code);
        ResultAssert.Failure(await provider.ExchangeAsync(new string('x', 4097), CancellationToken.None), IdentityErrors.InvalidFacebookCredential.Code);
        Assert.Empty(handler.Requests);
    }

    [Theory]
    [InlineData("not-json")]
    [InlineData("[]")]
    [InlineData("{}")]
    [InlineData("""{"access_token":false}""")]
    [InlineData("""{"access_token":"token","error":{}}""")]
    [InlineData("""{"access_token":"first","access_token":"second"}""")]
    [InlineData("""{"access_token":"token\r\nInjected: header"}""")]
    [InlineData("""{"access_token":"token","token_type":"other"}""")]
    public async Task InvalidToken_DoesNotRequestAProfileAsync(string body) {
        using var handler = new RecordingHandler { Exchange = body };
        using var http = new HttpClient(handler);
        ResultAssert.Failure(await CreateProvider(http).ExchangeAsync(Code, CancellationToken.None), IdentityErrors.InvalidFacebookCredential.Code);
        Assert.Single(handler.Requests);
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("""{"id":123}""")]
    [InlineData("""{"id":"0"}""")]
    [InlineData("""{"id":"123x"}""")]
    [InlineData("""{"id":"1","id":"2"}""")]
    [InlineData("""{"id":"1","email":"Name <user@example.test>"}""")]
    [InlineData("""{"id":"1","email":"invalid"}""")]
    [InlineData("""{"id":"1","first_name":"Bad\nName"}""")]
    [InlineData("""{"id":"1","last_name":{}}""")]
    public async Task InvalidProfile_DoesNotReturnAnIdentityAsync(string body) {
        using var handler = new RecordingHandler { Profile = body };
        using var http = new HttpClient(handler);
        ResultAssert.Failure(await CreateProvider(http).ExchangeAsync(Code, CancellationToken.None), IdentityErrors.InvalidFacebookCredential.Code);
        Assert.Equal(2, handler.Requests.Count);
    }

    [Theory]
    [InlineData(HttpStatusCode.BadRequest, true)]
    [InlineData(HttpStatusCode.Unauthorized, true)]
    [InlineData(HttpStatusCode.Redirect, false)]
    [InlineData(HttpStatusCode.TooManyRequests, false)]
    [InlineData(HttpStatusCode.BadGateway, false)]
    public async Task HttpFailure_DoesNotRetryOrExposeProviderDetailsAsync(HttpStatusCode status, bool rejected) {
        using var handler = new RecordingHandler { Status = status, Exchange = "private-error" };
        using var http = new HttpClient(handler);
        Assert.Equal(rejected ? IdentityErrors.InvalidFacebookCredential : IdentityErrors.FacebookUnavailable,
            ResultAssert.Failure(await CreateProvider(http).ExchangeAsync(Code, CancellationToken.None)));
        Assert.Single(handler.Requests);
    }

    [Theory]
    [InlineData("timeout")]
    [InlineData("transport")]
    [InlineData("oversized")]
    public async Task ProviderFailures_AreUnavailableAsync(string scenario) {
        using RecordingHandler handler = scenario switch {
            "timeout" => new() { Failure = new OperationCanceledException("private-timeout") },
            "transport" => new() { Failure = new HttpRequestException("private-transport") },
            _ => new() { Profile = new string('x', 32769) },
        };
        using var http = new HttpClient(handler);
        Assert.Equal(IdentityErrors.FacebookUnavailable,
            ResultAssert.Failure(await CreateProvider(http).ExchangeAsync(Code, CancellationToken.None)));
    }

    [Fact]
    public async Task UndeclaredResponseLength_EnforcesTheSameByteLimitBeforeRequestingTheProfileAsync() {
        using var handler = new RecordingHandler {
            Exchange = Token.PadRight((32 * 1024) + 1),
            OmitContentLength = true,
        };
        using var http = new HttpClient(handler);

        Assert.Equal(IdentityErrors.FacebookUnavailable,
            ResultAssert.Failure(await CreateProvider(http).ExchangeAsync(Code, CancellationToken.None)));
        Assert.Single(handler.Requests);
    }

    [Fact]
    public async Task CallerCancellation_PropagatesWithoutAProfileRequestAsync() {
        using var source = new CancellationTokenSource();
        using var handler = new RecordingHandler { BeforeResponse = source.Cancel };
        using var http = new HttpClient(handler);
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => CreateProvider(http).ExchangeAsync(Code, source.Token));
        Assert.Single(handler.Requests);
    }

    private static ServiceProvider CreateServices(string? field = null, string? value = null) {
        var settings = new Dictionary<string, string?>(StringComparer.Ordinal) {
            ["FacebookAuth:Enabled"] = "true",
            ["FacebookAuth:AppId"] = "12345",
            ["FacebookAuth:AppSecret"] = Secret,
            ["FacebookAuth:RedirectUri"] = Redirect,
        };
        if (field is not null) {
            settings[$"FacebookAuth:{field}"] = value;
        }
        IConfiguration configuration = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();
        return new ServiceCollection().AddIdentityProvider(configuration).BuildServiceProvider();
    }

    private static FacebookAuthProvider CreateProvider(HttpClient http) =>
        new(http, Options.Create(new FacebookAuthOptions { Enabled = true, AppId = "12345", AppSecret = Secret, RedirectUri = Redirect }));

    [ExcludeFromCodeCoverage]
    private sealed class RecordingHandler : HttpMessageHandler {
        public List<(HttpMethod Method, Uri Uri, string? Authorization, string? Form)> Requests { get; } = [];
        public string Exchange { get; init; } = Token;
        public string Profile { get; init; } = "{}";
        public HttpStatusCode Status { get; init; } = HttpStatusCode.OK;
        public bool OmitContentLength { get; init; }
        public Exception? Failure { get; init; }
        public Action? BeforeResponse { get; init; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            string? form = request.Content is null ? null : await request.Content.ReadAsStringAsync(cancellationToken);
            Requests.Add((request.Method, request.RequestUri!, request.Headers.Authorization?.ToString(), form));
            BeforeResponse?.Invoke();
            cancellationToken.ThrowIfCancellationRequested();
            if (Failure is not null) {
                throw Failure;
            }
            string body = Requests.Count == 1 ? Exchange : Profile;
            var content = new StringContent(body, Encoding.UTF8, "application/json");
            if (OmitContentLength) {
                content.Headers.ContentLength = null;
            }
            return new HttpResponseMessage(Status) { Content = content };
        }
    }
}
