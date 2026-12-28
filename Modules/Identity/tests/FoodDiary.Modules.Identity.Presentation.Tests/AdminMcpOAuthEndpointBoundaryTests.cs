using System.Globalization;
using System.Security.Claims;
using System.Text;
using FoodDiary.Mediator;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Services;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Domain.Entities.Users;
using FoodDiary.Modules.Identity.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Identity.Presentation.Security;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Results;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Primitives;
using OpenIddict.Abstractions;
using OpenIddict.Server;
using OpenIddict.Server.AspNetCore;
using static OpenIddict.Abstractions.OpenIddictConstants;

namespace FoodDiary.Modules.Identity.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class AdminMcpOAuthEndpointBoundaryTests {
    private static readonly Uri Issuer = new("https://admin.example.test/");
    private static readonly Uri WebOrigin = new("https://app.example.test/");
    private static readonly Uri Resource = new(Issuer, AdminMcpAccess.ResourcePath);
    private static readonly Uri Callback = new("http://127.0.0.1:38107/callback");
    private const string ServerScheme = OpenIddictServerAspNetCoreDefaults.AuthenticationScheme;

    [Theory]
    [InlineData("resource", Errors.InvalidTarget)]
    [InlineData("redirect", Errors.InvalidRequest)]
    [InlineData("scope", Errors.InvalidScope)]
    public async Task ConsentRejectsMismatchedProtocolParametersBeforeLookingUpTheBrowser(string mismatch, string expectedError) {
        IAuthenticationService authentication = Substitute.For<IAuthenticationService>();
        IAntiforgery antiforgery = Substitute.For<IAntiforgery>();
        await using WebApplication app = CreateApp(authentication, antiforgery);
        OpenIddictRequest request = CreateRequest(mismatch is "resource" ? WebOrigin : Resource);
        if (mismatch is "redirect") {
            request.RedirectUri = new Uri(WebOrigin, "/callback").AbsoluteUri;
        }
        if (mismatch is "scope") {
            request.Scope += " " + RecipePluginAccess.RecipeScope;
        }
        DefaultHttpContext context = CreateContext(app, request, HttpMethods.Get);

        await DispatchAsync(app, context, RecipePluginAccess.AuthorizationPath);

        await AssertForbiddenAsync(authentication, context, expectedError);
        _ = authentication.DidNotReceiveWithAnyArgs().AuthenticateAsync(default!, default);
        antiforgery.DidNotReceiveWithAnyArgs().GetAndStoreTokens(default!);
    }

    [Theory]
    [InlineData(true, "en", "You can connect Codex for up to {0} minutes after signing in")]
    [InlineData(true, "ru", "Подключить Codex можно в течение {0} минут после входа")]
    [InlineData(false, "en", "After signing in, reload this page.")]
    [InlineData(false, "ru", "После входа обнови эту страницу.")]
    public async Task AnonymousGetShowsLocalizedSignInAndAnonymousPostCannotApprove(bool admin, string language, string signInHint) {
        IAuthenticationService authentication = Substitute.For<IAuthenticationService>();
        authentication.AuthenticateAsync(Arg.Any<HttpContext>(), BrowserSessionCookieService.Scheme).Returns(AuthenticateResult.NoResult());
        await using WebApplication app = CreateApp(authentication, Substitute.For<IAntiforgery>(), standalone: admin);
        Uri resource = admin ? Resource : new Uri(Issuer, RecipePluginAccess.ResourcePath);
        DefaultHttpContext get = CreateContext(app, CreateRequest(resource, admin), HttpMethods.Get);
        DefaultHttpContext post = CreateContext(app, CreateRequest(resource, admin), HttpMethods.Post);
        await using var body = new MemoryStream();
        get.Response.Body = body;
        CultureInfo previous = CultureInfo.CurrentUICulture;
        try {
            CultureInfo.CurrentUICulture = CultureInfo.GetCultureInfo(language);
            await DispatchAsync(app, get, RecipePluginAccess.AuthorizationPath);
        } finally {
            CultureInfo.CurrentUICulture = previous;
        }
        await DispatchAsync(app, post, RecipePluginAccess.AuthorizationPath);

        string html = Encoding.UTF8.GetString(body.ToArray());
        string expectedHint = string.Format(CultureInfo.InvariantCulture, signInHint, PrivilegedSessionService.ConfirmationLifetime.TotalMinutes);
        Assert.Multiple(
            () => Assert.Equal(StatusCodes.Status200OK, get.Response.StatusCode),
            () => Assert.Equal("no-store", get.Response.Headers.CacheControl.ToString()),
            () => Assert.Contains(expectedHint, html, StringComparison.Ordinal),
            () => Assert.Contains("https://app.example.test/?auth=login", html, StringComparison.Ordinal),
            () => Assert.DoesNotContain("<form", html, StringComparison.Ordinal));
        if (admin) {
            bool russian = string.Equals(language, "ru", StringComparison.Ordinal);
            Assert.Multiple(
                () => Assert.Contains(russian ? "Войти в FoodDiary" : "Sign in to FoodDiary", html, StringComparison.Ordinal),
                () => Assert.Contains(russian ? "обнови её и нажми «Разрешить»" : "reload it, and select Allow", html, StringComparison.Ordinal));
        }
        await AssertForbiddenAsync(authentication, post, Errors.AccessDenied);
        await authentication.DidNotReceive().SignInAsync(Arg.Any<HttpContext>(), ServerScheme, Arg.Any<ClaimsPrincipal>(), Arg.Any<AuthenticationProperties>());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task TokenExchangeRejectsMismatchedResourceOrMissingGrant(bool boundResource) {
        IAuthenticationService authentication = Substitute.For<IAuthenticationService>();
        authentication.AuthenticateAsync(Arg.Any<HttpContext>(), ServerScheme).Returns(AuthenticateResult.NoResult());
        await using WebApplication app = CreateApp(authentication, Substitute.For<IAntiforgery>());
        DefaultHttpContext context = CreateContext(app, CreateRequest(boundResource ? Resource : WebOrigin), HttpMethods.Post);

        await DispatchAsync(app, context, RecipePluginAccess.TokenPath);

        await AssertForbiddenAsync(authentication, context, boundResource ? Errors.InvalidGrant : Errors.InvalidTarget);
        await authentication.Received(boundResource ? 1 : 0).AuthenticateAsync(context, ServerScheme);
    }

    [Theory]
    [InlineData("invalid-token")]
    [InlineData("deny")]
    public async Task ConfirmedBrowserSessionRequiresAValidFormWithAnExplicitApproval(string decision) {
        AdminMcpAuthorizationSettings settings = CreateSettings();
        var operatorId = new UserId(settings.OperatorUserId);
        DateTime now = TimeProvider.System.GetUtcNow().UtcDateTime;
        var session = UserRefreshTokenSession.Create(RefreshTokenSessionId.New(), operatorId, "fixture", rememberMe: false,
            "password", ipAddress: null, userAgent: null, now.AddMinutes(-1), now.AddHours(1));
        IUserSessionPrincipalReader principals = Substitute.For<IUserSessionPrincipalReader>();
        principals.GetCurrentAsync(operatorId, Arg.Any<DateTime>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(new UserSessionPrincipalModel(operatorId, "operator@example.test", [RoleNames.Admin], AccessTokenCapUtc: null, SecurityVersion: 1)));
        IUserAccessTokenSessionReader sessions = Substitute.For<IUserAccessTokenSessionReader>();
        sessions.IsActiveAsync(operatorId.Value, session.Id.Value, Arg.Any<CancellationToken>()).Returns(returnThis: true);
        IRefreshTokenSessionReadRepository refreshSessions = Substitute.For<IRefreshTokenSessionReadRepository>();
        refreshSessions.GetByIdAsync(session.Id, Arg.Any<CancellationToken>()).Returns(session);
        var authorization = new AdminMcpAuthorization(settings, principals, sessions,
            new PrivilegedSessionService(refreshSessions, TimeProvider.System), TimeProvider.System, Substitute.For<ISender>());
        var browser = new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, operatorId.Value.ToString("D")),
            new Claim(JwtSecurityClaimNames.RefreshSessionId, session.Id.Value.ToString("D")),
            new Claim(JwtSecurityClaimNames.SecurityVersion, "1"),
        ], BrowserSessionCookieService.Scheme));
        IAuthenticationService authentication = Substitute.For<IAuthenticationService>();
        authentication.AuthenticateAsync(Arg.Any<HttpContext>(), BrowserSessionCookieService.Scheme)
            .Returns(AuthenticateResult.Success(new AuthenticationTicket(browser, BrowserSessionCookieService.Scheme)));
        IAntiforgery antiforgery = Substitute.For<IAntiforgery>();
        if (decision is "invalid-token") {
            antiforgery.ValidateRequestAsync(Arg.Any<HttpContext>()).Returns(Task.FromException(new AntiforgeryValidationException("Invalid fixture token.")));
        }
        await using WebApplication app = CreateApp(authentication, antiforgery, settings, authorization);
        DefaultHttpContext context = CreateContext(app, CreateRequest(Resource), HttpMethods.Post);
        context.Request.Form = new FormCollection(new Dictionary<string, StringValues>(StringComparer.Ordinal) {
            ["fooddiary_decision"] = decision is "deny" ? "deny" : "approve",
        });

        await DispatchAsync(app, context, RecipePluginAccess.AuthorizationPath);

        await antiforgery.Received(1).ValidateRequestAsync(context);
        await authentication.DidNotReceive().SignInAsync(Arg.Any<HttpContext>(), ServerScheme, Arg.Any<ClaimsPrincipal>(), Arg.Any<AuthenticationProperties>());
        if (decision is "deny") {
            await AssertForbiddenAsync(authentication, context, Errors.AccessDenied);
        } else {
            Assert.Equal(StatusCodes.Status400BadRequest, context.Response.StatusCode);
            await authentication.DidNotReceive().ForbidAsync(Arg.Any<HttpContext>(), ServerScheme, Arg.Any<AuthenticationProperties>());
        }
    }

    [Theory]
    [InlineData("none")]
    [InlineData("wrong")]
    [InlineData("multiple")]
    public async Task CurrentOperatorRequiresAnExactResourceAudience(string audience) {
        AdminMcpAuthorizationSettings settings = CreateSettings();
        IUserSessionPrincipalReader principals = Substitute.For<IUserSessionPrincipalReader>();
        var authorization = new AdminMcpAuthorization(settings, principals, Substitute.For<IUserAccessTokenSessionReader>(),
            new PrivilegedSessionService(Substitute.For<IRefreshTokenSessionReadRepository>(), TimeProvider.System), TimeProvider.System, Substitute.For<ISender>());
        var principal = new ClaimsPrincipal(new ClaimsIdentity(ServerScheme));
        _ = principal.SetAudiences(audience switch {
            "wrong" => [WebOrigin.AbsoluteUri],
            "multiple" => [Resource.AbsoluteUri, WebOrigin.AbsoluteUri],
            _ => [],
        });

        Assert.Null(await authorization.GetCurrentOperatorAsync(principal, CancellationToken.None));
        _ = principals.DidNotReceiveWithAnyArgs().GetCurrentAsync(default, default, default);
    }

    [Fact]
    public async Task MonthlyGrantEndsAtItsAbsoluteDeadlineAndStillRequiresAnActiveBrowserSession() {
        DateTimeOffset issued = new(2026, 12, 6, 13, 0, 0, TimeSpan.Zero);
        var clock = new GrantClock(issued);
        AdminMcpAuthorizationSettings settings = CreateSettings(TimeSpan.FromDays(30));
        IUserAccessTokenSessionReader sessions = Substitute.For<IUserAccessTokenSessionReader>();
        sessions.IsActiveAsync(settings.OperatorUserId, Arg.Any<Guid>(), Arg.Any<CancellationToken>()).Returns(returnThis: true);
        (AdminMcpAuthorization authorization, ClaimsPrincipal principal) = await CreateGrantAsync(settings, settings.GrantLifetime, clock, sessions);

        Assert.Equal(TimeSpan.FromDays(30), principal.GetRefreshTokenLifetime());

        clock.UtcNow = issued.AddDays(30).AddSeconds(-1);
        Assert.Equal(settings.OperatorUserId, await authorization.GetCurrentOperatorAsync(principal, CancellationToken.None));

        sessions.IsActiveAsync(settings.OperatorUserId, Arg.Any<Guid>(), Arg.Any<CancellationToken>()).Returns(returnThis: false);
        Assert.Null(await authorization.GetCurrentOperatorAsync(principal, CancellationToken.None));

        sessions.IsActiveAsync(settings.OperatorUserId, Arg.Any<Guid>(), Arg.Any<CancellationToken>()).Returns(returnThis: true);
        clock.UtcNow = issued.AddDays(30);
        Assert.Null(await authorization.GetCurrentOperatorAsync(principal, CancellationToken.None));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task IncreasingThePolicyDoesNotExtendAnExistingOneHourGrant(bool legacy) {
        DateTimeOffset issued = new(2026, 12, 6, 13, 0, 0, TimeSpan.Zero);
        var clock = new GrantClock(issued);
        AdminMcpAuthorizationSettings settings = CreateSettings(TimeSpan.FromDays(30));
        IUserAccessTokenSessionReader sessions = Substitute.For<IUserAccessTokenSessionReader>();
        sessions.IsActiveAsync(settings.OperatorUserId, Arg.Any<Guid>(), Arg.Any<CancellationToken>()).Returns(returnThis: true);
        (AdminMcpAuthorization authorization, ClaimsPrincipal principal) = await CreateGrantAsync(settings, TimeSpan.FromHours(1), clock, sessions);
        if (legacy) {
            _ = principal.SetClaim("fd_admin_mcp_grant_expires_at", (string?)null);
        }

        clock.UtcNow = issued.AddMinutes(59);
        Assert.Equal(settings.OperatorUserId, await authorization.GetCurrentOperatorAsync(principal, CancellationToken.None));

        clock.UtcNow = issued.AddHours(1);
        Assert.Null(await authorization.GetCurrentOperatorAsync(principal, CancellationToken.None));
    }

    [Fact]
    public async Task DecreasingThePolicyCapsAnExistingLongerGrant() {
        DateTimeOffset issued = new(2026, 12, 6, 13, 0, 0, TimeSpan.Zero);
        var clock = new GrantClock(issued);
        AdminMcpAuthorizationSettings settings = CreateSettings(TimeSpan.FromHours(1));
        IUserAccessTokenSessionReader sessions = Substitute.For<IUserAccessTokenSessionReader>();
        sessions.IsActiveAsync(settings.OperatorUserId, Arg.Any<Guid>(), Arg.Any<CancellationToken>()).Returns(returnThis: true);
        (AdminMcpAuthorization authorization, ClaimsPrincipal principal) = await CreateGrantAsync(settings, TimeSpan.FromDays(30), clock, sessions);

        clock.UtcNow = issued.AddMinutes(59);
        Assert.Equal(settings.OperatorUserId, await authorization.GetCurrentOperatorAsync(principal, CancellationToken.None));

        clock.UtcNow = issued.AddHours(1);
        Assert.Null(await authorization.GetCurrentOperatorAsync(principal, CancellationToken.None));
    }

    private static async Task<(AdminMcpAuthorization Authorization, ClaimsPrincipal Principal)> CreateGrantAsync(
        AdminMcpAuthorizationSettings settings, TimeSpan issuingLifetime, TimeProvider clock, IUserAccessTokenSessionReader sessions) {
        var operatorId = new UserId(settings.OperatorUserId);
        DateTime now = clock.GetUtcNow().UtcDateTime;
        var session = UserRefreshTokenSession.Create(RefreshTokenSessionId.New(), operatorId, "fixture", rememberMe: false,
            "password", ipAddress: null, userAgent: null, now.AddMinutes(-1), now.AddDays(31));
        IUserSessionPrincipalReader principals = Substitute.For<IUserSessionPrincipalReader>();
        principals.GetCurrentAsync(operatorId, Arg.Any<DateTime>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(new UserSessionPrincipalModel(operatorId, "operator@example.test", [RoleNames.Admin], AccessTokenCapUtc: null, SecurityVersion: 1)));
        IRefreshTokenSessionReadRepository refreshSessions = Substitute.For<IRefreshTokenSessionReadRepository>();
        refreshSessions.GetByIdAsync(session.Id, Arg.Any<CancellationToken>()).Returns(session);
        var privilegedSessions = new PrivilegedSessionService(refreshSessions, clock);
        var browser = new ClaimsPrincipal(new ClaimsIdentity([
            new Claim(ClaimTypes.NameIdentifier, operatorId.Value.ToString("D")),
            new Claim(JwtSecurityClaimNames.RefreshSessionId, session.Id.Value.ToString("D")),
            new Claim(JwtSecurityClaimNames.SecurityVersion, "1"),
        ], BrowserSessionCookieService.Scheme));
        IAuthenticationService authentication = Substitute.For<IAuthenticationService>();
        authentication.AuthenticateAsync(Arg.Any<HttpContext>(), BrowserSessionCookieService.Scheme)
            .Returns(AuthenticateResult.Success(new AuthenticationTicket(browser, BrowserSessionCookieService.Scheme)));
        ClaimsPrincipal? principal = null;
        _ = authentication.SignInAsync(Arg.Any<HttpContext>(), ServerScheme,
            Arg.Do<ClaimsPrincipal>(granted => principal = granted), Arg.Any<AuthenticationProperties>()).Returns(Task.CompletedTask);

        AdminMcpAuthorizationSettings issuingSettings = settings with { GrantLifetime = issuingLifetime };
        var issuingAuthorization = new AdminMcpAuthorization(issuingSettings, principals, sessions, privilegedSessions, clock, Substitute.For<ISender>());
        await using WebApplication app = CreateApp(authentication, Substitute.For<IAntiforgery>(), issuingSettings, issuingAuthorization);
        OpenIddictRequest request = CreateRequest(Resource);
        request.Scope = string.Join(' ', AdminMcpAccess.Scopes);
        DefaultHttpContext context = CreateContext(app, request, HttpMethods.Post);
        context.Request.Form = new FormCollection(new Dictionary<string, StringValues>(StringComparer.Ordinal) {
            ["fooddiary_decision"] = "approve",
        });
        await DispatchAsync(app, context, RecipePluginAccess.AuthorizationPath);

        Assert.NotNull(principal);
        _ = principal.SetAudiences(settings.Resource.AbsoluteUri);
        return (new AdminMcpAuthorization(settings, principals, sessions, privilegedSessions, clock, Substitute.For<ISender>()), principal);
    }

    private static AdminMcpAuthorizationSettings CreateSettings(TimeSpan? grantLifetime = null) =>
        new(Resource, Guid.NewGuid(), Callback, grantLifetime ?? TimeSpan.FromHours(1));

    [ExcludeFromCodeCoverage]
    private sealed class GrantClock(DateTimeOffset initial) : TimeProvider {
        public DateTimeOffset UtcNow { get; set; } = initial;

        public override DateTimeOffset GetUtcNow() => UtcNow;
    }

    private static WebApplication CreateApp(IAuthenticationService authentication, IAntiforgery antiforgery,
        AdminMcpAuthorizationSettings? settings = null, AdminMcpAuthorization? authorization = null, bool standalone = true) {
        settings ??= CreateSettings();
        authorization ??= new AdminMcpAuthorization(settings, Substitute.For<IUserSessionPrincipalReader>(), Substitute.For<IUserAccessTokenSessionReader>(),
            new PrivilegedSessionService(Substitute.For<IRefreshTokenSessionReadRepository>(), TimeProvider.System), TimeProvider.System, Substitute.For<ISender>());
        WebApplicationBuilder builder = WebApplication.CreateBuilder();
        builder.Services.AddSingleton(authentication);
        builder.Services.AddSingleton(antiforgery);
        builder.Services.AddSingleton(authorization);
        WebApplication app = builder.Build();
        if (standalone) {
            app.MapAdminMcpOAuth(Issuer, WebOrigin, settings);
        } else {
            app.MapRecipePluginOAuth(Issuer, WebOrigin, settings);
        }
        return app;
    }

    private static OpenIddictRequest CreateRequest(Uri resource, bool admin = true) {
        var request = new OpenIddictRequest {
            ClientId = admin ? AdminMcpAccess.ClientId : "recipe-client",
            RedirectUri = Callback.AbsoluteUri,
            Scope = admin ? AdminMcpAccess.Scopes[0] : RecipePluginAccess.RecipeScope,
        };
        request.SetParameter(Parameters.Resource, resource.AbsoluteUri);
        return request;
    }

    private static DefaultHttpContext CreateContext(WebApplication app, OpenIddictRequest request, string method) {
        var context = new DefaultHttpContext { RequestServices = app.Services };
        context.Request.Method = method;
        context.Features.Set(new OpenIddictServerAspNetCoreFeature { Transaction = new OpenIddictServerTransaction { Request = request } });
        return context;
    }

    private static Task DispatchAsync(WebApplication app, HttpContext context, string path) {
        RouteEndpoint endpoint = ((IEndpointRouteBuilder)app).DataSources.SelectMany(source => source.Endpoints).OfType<RouteEndpoint>()
            .Single(candidate => string.Equals(candidate.RoutePattern.RawText, path, StringComparison.Ordinal));
        return endpoint.RequestDelegate!(context);
    }

    private static Task AssertForbiddenAsync(IAuthenticationService authentication, HttpContext context, string expectedError) =>
        authentication.Received(1).ForbidAsync(context, ServerScheme, Arg.Is<AuthenticationProperties>(properties =>
            string.Equals(properties.Items[OpenIddictServerAspNetCoreConstants.Properties.Error], expectedError, StringComparison.Ordinal)));
}
