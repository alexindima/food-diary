using System.Net;
using System.Text;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Contracts.Authentication;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Identity.Infrastructure.Providers.Authentication;
using FoodDiary.Modules.Identity.Infrastructure.Providers.Options;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Primitives;
using NSubstitute;

namespace FoodDiary.Modules.Identity.Infrastructure.Tests.Integrations;

[ExcludeFromCodeCoverage]
public sealed class GoogleCodeExchangeTests {
    private const string Origin = "https://app.example";
    private const string ClientId = "test-client";
    private const string Secret = "test-secret+&";
    private const string Code = "test-code/+&=";
    private const string Credential = "test.id.token";
    private const string Response = """{"id_token":"test.id.token","access_token":"ignored","refresh_token":"ignored"}""";
    private readonly IGoogleTokenValidator _validator = Substitute.For<IGoogleTokenValidator>();

    [Fact]
    public async Task Registration_BindsSettingsAndDisablesRedirectsCookiesAndLoggingAsync() {
        IConfiguration configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
            ["GoogleAuth:ClientId"] = ClientId,
            ["GoogleAuth:ClientSecret"] = Secret,
            ["GoogleAuth:BrowserOrigin"] = Origin,
        }).Build();
        await using ServiceProvider provider = new ServiceCollection().AddIdentityProvider(configuration).BuildServiceProvider();
        await provider.GetRequiredService<IAsyncStartupValidator>().ValidateAsync(CancellationToken.None);
        Assert.IsType<GoogleCodeExchange>(provider.GetRequiredService<IGoogleCodeExchange>());
        GoogleAuthOptions options = provider.GetRequiredService<IOptions<GoogleAuthOptions>>().Value;
        Assert.Equal(Secret, options.ClientSecret);
        Assert.Equal(Origin, options.BrowserOrigin);

        HttpMessageHandler handler = provider.GetRequiredService<IHttpMessageHandlerFactory>().CreateHandler(nameof(IGoogleCodeExchange));
        while (handler is DelegatingHandler outer) {
            Assert.DoesNotContain("Logging", outer.GetType().Name, StringComparison.Ordinal);
            handler = outer.InnerHandler!;
        }
        HttpClientHandler transport = Assert.IsType<HttpClientHandler>(handler);
        Assert.False(transport.AllowAutoRedirect);
        Assert.False(transport.UseCookies);
    }

    [Theory]
    [InlineData(Origin)]
    [InlineData("http://localhost:4200")]
    [InlineData("https://app.example:8443")]
    public async Task Exchange_PostsTheBoundOriginAndValidatesOnlyTheIdTokenAsync(string origin) {
        using var handler = new RecordingHandler();
        using var http = new HttpClient(handler);
        using var source = new CancellationTokenSource();
        var identity = new GoogleIdentityPayload("issuer", "subject", "user@example.test", FirstName: null, LastName: null, Locale: null);
        _validator.ValidateCredentialAsync(Credential, source.Token).Returns(Result.Success(identity));

        Assert.Same(identity, ResultAssert.Success(await Create(http, origin).ExchangeAsync(Code, origin, source.Token)));
        Assert.Single(_validator.ReceivedCalls());
        Assert.Equal(1, handler.Calls);
        Dictionary<string, StringValues> form = QueryHelpers.ParseQuery(handler.Form);
        Assert.Equal(5, form.Count);
        Assert.Equal(ClientId, form["client_id"].ToString());
        Assert.Equal(Secret, form["client_secret"].ToString());
        Assert.Equal(Code, form["code"].ToString());
        Assert.Equal("authorization_code", form["grant_type"].ToString());
        Assert.Equal(origin, form["redirect_uri"].ToString());
    }

    [Theory]
    [InlineData("", Secret, Origin)]
    [InlineData(ClientId, "", Origin)]
    [InlineData(ClientId, "invalid secret", Origin)]
    [InlineData(ClientId, Secret, "")]
    [InlineData(ClientId, Secret, "http://app.example")]
    [InlineData(ClientId, Secret, "https://user@app.example")]
    [InlineData(ClientId, Secret, "https://app.example/")]
    [InlineData(ClientId, Secret, "https://app.example/callback")]
    [InlineData(ClientId, Secret, "https://app.example?query")]
    [InlineData(ClientId, Secret, "https://app.example#fragment")]
    public async Task MissingOrInvalidSettings_FailBeforeSendingCredentialsAsync(string id, string secret, string origin) {
        using var handler = new RecordingHandler();
        using var http = new HttpClient(handler);
        ResultAssert.Failure(await Create(http, origin, id, secret).ExchangeAsync(Code, origin, CancellationToken.None),
            IdentityErrors.GoogleNotConfigured.Code);
        Assert.Equal(0, handler.Calls);
        Assert.Empty(_validator.ReceivedCalls());
    }

    [Theory]
    [InlineData(Code, "")]
    [InlineData(Code, "null")]
    [InlineData(Code, "https://app.example.other")]
    [InlineData(Code, "https://app.example:444")]
    [InlineData(Code, "https://app.example/")]
    [InlineData("", Origin)]
    [InlineData("bad code", Origin)]
    [InlineData("bad\ncode", Origin)]
    [InlineData(null, Origin)]
    public async Task WrongOriginOrInvalidCode_DoesNotCallGoogleAsync(string? code, string origin) {
        using var handler = new RecordingHandler();
        using var http = new HttpClient(handler);
        ResultAssert.Failure(await Create(http).ExchangeAsync(code ?? new string('a', 4097), origin, CancellationToken.None),
            IdentityErrors.GoogleInvalidToken.Code);
        Assert.Equal(0, handler.Calls);
        Assert.Empty(_validator.ReceivedCalls());
    }

    [Theory]
    [InlineData("invalid-json")]
    [InlineData("[]")]
    [InlineData("""{"access_token":"not-an-id-token"}""")]
    [InlineData("""{"id_token":"test.id.token","error":"invalid_grant"}""")]
    [InlineData("""{"id_token":"test.id.token","id_token":"other"}""")]
    [InlineData("""{"id_token":42}""")]
    [InlineData("""{"id_token":" "}""")]
    [InlineData(null)]
    public async Task InvalidResponse_NeverFallsBackToAnotherTokenAsync(string? body) {
        string oversized = new('x', IdentityInputLimits.MaximumGoogleCredentialLength + 1);
        using var handler = new RecordingHandler { Body = body ?? $$"""{"id_token":"{{oversized}}"}""" };
        using var http = new HttpClient(handler);
        Assert.Equal(IdentityErrors.GoogleInvalidToken, ResultAssert.Failure(await Create(http).ExchangeAsync(Code, Origin, CancellationToken.None)));
        Assert.Equal(1, handler.Calls);
        Assert.Empty(_validator.ReceivedCalls());
    }

    [Theory]
    [InlineData("timeout")]
    [InlineData("transport")]
    [InlineData("redirect")]
    [InlineData("rejected")]
    [InlineData("oversized")]
    public async Task ProviderFailure_DoesNotRetryOrExposeTheResponseAsync(string scenario) {
        using RecordingHandler handler = scenario switch {
            "timeout" => new() { Failure = new OperationCanceledException("private timeout") },
            "transport" => new() { Failure = new HttpRequestException("private transport failure") },
            "redirect" => new() { Status = HttpStatusCode.Redirect },
            "rejected" => new() { Status = HttpStatusCode.BadRequest },
            _ => new() { Body = Response.PadRight((32 * 1024) + 1) },
        };
        using var http = new HttpClient(handler);
        Assert.Equal(IdentityErrors.GoogleInvalidToken, ResultAssert.Failure(await Create(http).ExchangeAsync(Code, Origin, CancellationToken.None)));
        Assert.Equal(1, handler.Calls);
        Assert.Empty(_validator.ReceivedCalls());
    }

    [Fact]
    public async Task ValidationFailure_IsPreservedAsync() {
        using var handler = new RecordingHandler();
        using var http = new HttpClient(handler);
        _validator.ValidateCredentialAsync(Credential, CancellationToken.None)
            .Returns(Result.Failure<GoogleIdentityPayload>(IdentityErrors.GoogleEmailNotVerified));
        ResultAssert.Failure(await Create(http).ExchangeAsync(Code, Origin, CancellationToken.None), IdentityErrors.GoogleEmailNotVerified.Code);
    }

    [Fact]
    public async Task CallerCancellation_PropagatesBeforeValidationAsync() {
        using var source = new CancellationTokenSource();
        using var handler = new RecordingHandler { BeforeResponse = source.Cancel };
        using var http = new HttpClient(handler);
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => Create(http).ExchangeAsync(Code, Origin, source.Token));
        Assert.Empty(_validator.ReceivedCalls());
    }

    private GoogleCodeExchange Create(HttpClient http, string origin = Origin, string id = ClientId, string secret = Secret) =>
        new(http, Options.Create(new GoogleAuthOptions { ClientId = id, ClientSecret = secret, BrowserOrigin = origin }), _validator);

    [ExcludeFromCodeCoverage]
    private sealed class RecordingHandler : HttpMessageHandler {
        public int Calls { get; private set; }
        public string? Form { get; private set; }
        public string Body { get; init; } = Response;
        public HttpStatusCode Status { get; init; } = HttpStatusCode.OK;
        public Exception? Failure { get; init; }
        public Action? BeforeResponse { get; init; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            Calls++;
            Assert.Equal(HttpMethod.Post, request.Method);
            Assert.Equal("https://oauth2.googleapis.com/token", request.RequestUri!.AbsoluteUri);
            Assert.Null(request.Headers.Authorization);
            Assert.Equal("application/x-www-form-urlencoded", request.Content!.Headers.ContentType!.MediaType);
            Form = await request.Content.ReadAsStringAsync(cancellationToken);
            BeforeResponse?.Invoke();
            cancellationToken.ThrowIfCancellationRequested();
            if (Failure is not null) {
                throw Failure;
            }
            var content = new StringContent(Body, Encoding.UTF8, "application/json");
            content.Headers.ContentLength = null;
            return new HttpResponseMessage(Status) { Content = content };
        }
    }
}
