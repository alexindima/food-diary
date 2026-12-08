using System.Collections.Immutable;
using System.Security.Claims;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Responses;
using FoodDiary.Presentation.Api.Policies;
using Microsoft.AspNetCore;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using OpenIddict.Abstractions;
using OpenIddict.Server.AspNetCore;
using static OpenIddict.Abstractions.OpenIddictConstants;
using HttpResults = Microsoft.AspNetCore.Http.Results;

namespace FoodDiary.Modules.Identity.Presentation.Security;

public static class RecipePluginOAuthEndpoints {
    private const string Scheme = OpenIddictServerAspNetCoreDefaults.AuthenticationScheme;
    private const string DecisionField = "fooddiary_decision";
    private const string DraftCallbackClaim = "fooddiary_recipe_plugin_draft_callback";

    public static IEndpointRouteBuilder MapRecipePluginOAuth(
        this IEndpointRouteBuilder endpoints, Uri recipeOrigin, Uri webOrigin, AdminMcpAuthorizationSettings? admin = null,
        Uri? authorizationIssuer = null, Uri? primaryTokenOrigin = null, RecipePluginDraftClient? draftClient = null, bool enableDiaryTools = false) =>
        MapOAuth(endpoints, authorizationIssuer ?? recipeOrigin, webOrigin, new Uri(recipeOrigin, RecipePluginAccess.ResourcePath),
            admin, primaryTokenOrigin, draftClient, enableDiaryTools);

    public static IEndpointRouteBuilder MapAdminMcpOAuth(
        this IEndpointRouteBuilder endpoints, Uri issuer, Uri webOrigin, AdminMcpAuthorizationSettings admin) =>
        MapOAuth(endpoints, issuer, webOrigin, recipeResource: null, admin);

    private static IEndpointRouteBuilder MapOAuth(
        IEndpointRouteBuilder endpoints, Uri issuer, Uri webOrigin, Uri? recipeResource, AdminMcpAuthorizationSettings? admin,
        Uri? primaryTokenOrigin = null, RecipePluginDraftClient? draftClient = null, bool enableDiaryTools = false) {
        string[] recipeScopes = [.. RecipePluginAccess.Scopes.Where(scope => enableDiaryTools || !RecipePluginAccess.IsDiaryScope(scope))];
        HashSet<string> allowedRecipeScopes = recipeScopes.ToHashSet(StringComparer.Ordinal);
        endpoints.MapMethods(RecipePluginAccess.AuthorizationPath, ["GET", "POST"],
                (HttpContext context, IAntiforgery antiforgery) =>
                    AuthorizeAsync(context, antiforgery, recipeResource, webOrigin, admin, draftClient, allowedRecipeScopes))
            .RequireHost(webOrigin.Authority)
            .WithMetadata(new ConsentEndpoint())
            .ExcludeFromDescription()
            .AllowAnonymous();
        Func<HttpContext, Task<IResult>> exchange = context => ExchangeAsync(context, recipeResource, admin, draftClient);
        string[] tokenHosts = primaryTokenOrigin is null ? [issuer.Authority] : [primaryTokenOrigin.Authority, issuer.Authority];
        endpoints.MapPost(RecipePluginAccess.TokenPath, exchange)
            .RequireHost(tokenHosts)
            .ExcludeFromDescription()
            .AllowAnonymous();
        if (recipeResource is not null) {
            MapResourceMetadata(endpoints, issuer, RecipePluginAccess.ResourceMetadataPath, recipeResource,
                recipeScopes);
        }
        if (admin is not null) {
            MapResourceMetadata(endpoints, issuer, AdminMcpAccess.ResourceMetadataPath, admin.Resource, AdminMcpAccess.Scopes);
        }
        return endpoints;
    }

    private static void MapResourceMetadata(
        IEndpointRouteBuilder endpoints, Uri issuer, string path, Uri resource, IReadOnlyList<string> scopes) =>
        endpoints.MapGet(path, () => HttpResults.Json(new {
            resource = resource.AbsoluteUri,
            authorization_servers = new[] { issuer.AbsoluteUri },
            scopes_supported = scopes,
        }))
            .RequireHost(resource.Authority)
            .ExcludeFromDescription()
            .AllowAnonymous();

    private static async Task<IResult> AuthorizeAsync(
        HttpContext context, IAntiforgery antiforgery, Uri? recipeResource, Uri webOrigin, AdminMcpAuthorizationSettings? admin,
        RecipePluginDraftClient? draftClient, IReadOnlySet<string> recipeScopes) {
        if (context.GetOpenIddictServerRequest() is not { } request) {
            return HttpResults.NotFound();
        }
        if (admin is not null && IsAdminClient(request)) {
            return await AuthorizeAdminAsync(context, antiforgery, request, admin, webOrigin);
        }
        if (recipeResource is not { } resource) {
            return Reject(Errors.UnauthorizedClient);
        }
        bool matchesDraftCallback = draftClient?.MatchesClient(request.ClientId) == true &&
            draftClient.MatchesRedirect(request.RedirectUri);
        if (!HasResource(request, resource) && (!matchesDraftCallback || request.HasParameter(Parameters.Resource))) {
            return Reject(Errors.InvalidTarget);
        }

        ImmutableArray<string> scopes = request.GetScopes();
        if (!scopes.Any(recipeScopes.Contains) ||
            scopes.Any(scope => !recipeScopes.Contains(scope) && scope is not Scopes.OfflineAccess)) {
            return Reject(Errors.InvalidScope);
        }

        AuthenticateResult browser = await context.AuthenticateAsync(BrowserSessionCookieService.Scheme);
        if (!browser.Succeeded || browser.Principal is not { } user ||
            ImpersonationCookieService.HasContext(context) ||
            BrowserSessionCookieService.IsAdmin(context) ||
            !IsOrdinaryBrowserPrincipal(user) ||
            !Guid.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out Guid userId) || userId == Guid.Empty) {
            return HttpMethods.IsGet(context.Request.Method)
                ? ReplyHtml(context, RecipePluginConsentPage.SignIn(webOrigin))
                : Reject(Errors.AccessDenied);
        }

        if (HttpMethods.IsGet(context.Request.Method)) {
            AntiforgeryTokenSet tokens = antiforgery.GetAndStoreTokens(context);
            return ReplyHtml(context, RecipePluginConsentPage.Render(request, tokens, DecisionField));
        }

        try {
            await antiforgery.ValidateRequestAsync(context);
        } catch (AntiforgeryValidationException) {
            return HttpResults.BadRequest();
        }

        IFormCollection form = await context.Request.ReadFormAsync(context.RequestAborted);
        if (form[DecisionField].Count != 1 || form[DecisionField] != "approve") {
            return await CompleteConsentAsync(context, Reject(Errors.AccessDenied), request.RedirectUri);
        }
        var identity = new ClaimsIdentity(Scheme, Claims.Name, Claims.Role);
        identity.SetClaim(Claims.Subject, userId.ToString("D"));
        identity.SetClaim(JwtSecurityClaimNames.RefreshSessionId, user.FindFirstValue(JwtSecurityClaimNames.RefreshSessionId));
        identity.SetClaim(JwtSecurityClaimNames.SecurityVersion, user.FindFirstValue(JwtSecurityClaimNames.SecurityVersion));
        var principal = new ClaimsPrincipal(identity);
        principal.SetScopes(scopes);
        principal.SetResources(resource.AbsoluteUri);
        if (matchesDraftCallback) {
            // The encrypted grant remembers the callback even when a refresh request omits it.
            principal.SetClaim(DraftCallbackClaim, request.RedirectUri);
        }
        principal.SetDestinations(static claim => string.Equals(claim.Type, DraftCallbackClaim, StringComparison.Ordinal)
            ? []
            : [Destinations.AccessToken]);
        return await CompleteConsentAsync(context, HttpResults.SignIn(principal, authenticationScheme: Scheme), request.RedirectUri);
    }

    private static async Task<IResult> AuthorizeAdminAsync(HttpContext context, IAntiforgery antiforgery,
        OpenIddictRequest request, AdminMcpAuthorizationSettings admin, Uri webOrigin) {
        if (!HasResource(request, admin.Resource)) {
            return Reject(Errors.InvalidTarget);
        }
        if (!string.Equals(request.RedirectUri, admin.RedirectUri.AbsoluteUri, StringComparison.Ordinal)) {
            return Reject(Errors.InvalidRequest);
        }
        ImmutableArray<string> scopes = request.GetScopes();
        if (!scopes.Any(IsAdminScope) || scopes.Any(static scope => !IsAdminScope(scope) && scope is not Scopes.OfflineAccess)) {
            return Reject(Errors.InvalidScope);
        }

        AdminMcpAuthorization authorization = context.RequestServices.GetRequiredService<AdminMcpAuthorization>();
        AuthenticateResult browser = await context.AuthenticateAsync(BrowserSessionCookieService.Scheme);
        if (!browser.Succeeded || browser.Principal is not { } user || ImpersonationCookieService.HasContext(context) ||
            BrowserSessionCookieService.IsAdmin(context) ||
            !await authorization.CanAuthorizeBrowserAsync(user, context.RequestAborted)) {
            return HttpMethods.IsGet(context.Request.Method)
                ? ReplyHtml(context, RecipePluginConsentPage.SignIn(webOrigin, admin: true))
                : Reject(Errors.AccessDenied);
        }

        if (HttpMethods.IsGet(context.Request.Method)) {
            return ReplyHtml(context, RecipePluginConsentPage.Render(request, antiforgery.GetAndStoreTokens(context), DecisionField, admin: true));
        }
        try {
            await antiforgery.ValidateRequestAsync(context);
        } catch (AntiforgeryValidationException) {
            return HttpResults.BadRequest();
        }
        IFormCollection form = await context.Request.ReadFormAsync(context.RequestAborted);
        if (form[DecisionField].Count != 1 || form[DecisionField] != "approve") {
            return await CompleteConsentAsync(context, Reject(Errors.AccessDenied), request.RedirectUri, admin: true);
        }

        var identity = new ClaimsIdentity(Scheme, Claims.Name, Claims.Role);
        identity.SetClaim(Claims.Subject, admin.OperatorUserId.ToString("D"));
        identity.SetClaim(JwtSecurityClaimNames.RefreshSessionId, user.FindFirstValue(JwtSecurityClaimNames.RefreshSessionId));
        identity.SetClaim(JwtSecurityClaimNames.SecurityVersion, user.FindFirstValue(JwtSecurityClaimNames.SecurityVersion));
        var principal = new ClaimsPrincipal(identity);
        principal.SetScopes(scopes);
        principal.SetResources(admin.Resource.AbsoluteUri);
        authorization.StampGrant(principal);
        principal.SetDestinations(static _ => [Destinations.AccessToken]);
        return await CompleteConsentAsync(context, HttpResults.SignIn(principal, authenticationScheme: Scheme), request.RedirectUri, admin: true);
    }

    private static async Task<IResult> CompleteConsentAsync(HttpContext context, IResult authorization, string? registeredRedirect, bool admin = false) {
        if (context.Request.Headers["Sec-Fetch-Mode"] != "navigate") {
            return authorization;
        }

        // Start a new navigation so the consent form's CSP does not govern the provider's redirect chain.
        await authorization.ExecuteAsync(context);
        HttpResponse response = context.Response;
        if (response.HasStarted || response.StatusCode != StatusCodes.Status302Found ||
            !Uri.TryCreate(response.Headers.Location.ToString(), UriKind.Absolute, out Uri? destination) ||
            !string.Equals(destination.GetLeftPart(UriPartial.Path), registeredRedirect, StringComparison.Ordinal)) {
            return HttpResults.Empty;
        }

        response.StatusCode = StatusCodes.Status200OK;
        response.ContentLength = null;
        response.Headers.Remove("Location");
        return ReplyHtml(context, RecipePluginConsentPage.Continue(destination, admin), isRedirectPage: true);
    }

    private static async Task<IResult> ExchangeAsync(
        HttpContext context, Uri? recipeResource, AdminMcpAuthorizationSettings? admin, RecipePluginDraftClient? draftClient) {
        if (context.GetOpenIddictServerRequest() is not { } request) {
            return HttpResults.NotFound();
        }
        if (admin is not null && IsAdminClient(request)) {
            return await ExchangeAdminAsync(context, request, admin);
        }
        if (recipeResource is not { } resource) {
            return Reject(Errors.UnauthorizedClient);
        }
        RecipePluginDraftClient? draftGrantClient = draftClient is not null && !request.HasParameter(Parameters.Resource) &&
            draftClient.MatchesClient(request.ClientId) && (request.IsRefreshTokenGrantType() ||
                (request.IsAuthorizationCodeGrantType() && draftClient.MatchesRedirect(request.RedirectUri)))
            ? draftClient
            : null;
        if (draftGrantClient is null && !HasResource(request, resource)) {
            return Reject(Errors.InvalidTarget);
        }
        AuthenticateResult grant = await context.AuthenticateAsync(Scheme);
        IDelegatedAccessTokenValidator validator = context.RequestServices.GetRequiredService<IDelegatedAccessTokenValidator>();
        if (!grant.Succeeded || grant.Principal is not { } principal ||
            !principal.HasResource(resource.AbsoluteUri) ||
            !await validator.IsCurrentAsync(principal, context.RequestAborted)) {
            return Reject(Errors.InvalidGrant);
        }
        if (draftGrantClient is not null && (principal.GetResources().Length != 1 ||
            !draftGrantClient.MatchesRedirect(principal.GetClaim(DraftCallbackClaim)))) {
            return Reject(Errors.InvalidTarget);
        }
        return HttpResults.SignIn(principal, authenticationScheme: Scheme);
    }

    private static async Task<IResult> ExchangeAdminAsync(
        HttpContext context, OpenIddictRequest request, AdminMcpAuthorizationSettings admin) {
        if (!request.GetResources().IsEmpty && !HasResource(request, admin.Resource)) {
            return Reject(Errors.InvalidTarget);
        }
        AuthenticateResult grant = await context.AuthenticateAsync(Scheme);
        AdminMcpAuthorization authorization = context.RequestServices.GetRequiredService<AdminMcpAuthorization>();
        if (!grant.Succeeded || grant.Principal is not { } principal ||
            principal.GetResources() is not [string resource] || !string.Equals(resource, admin.Resource.AbsoluteUri, StringComparison.Ordinal) ||
            !await authorization.IsCurrentGrantAsync(principal, context.RequestAborted)) {
            return Reject(Errors.InvalidGrant, "Sign in to FoodDiary again and reconnect fooddiary-admin in Codex.");
        }
        return HttpResults.SignIn(principal, authenticationScheme: Scheme);
    }

    private static bool IsAdminClient(OpenIddictRequest request) =>
        string.Equals(request.ClientId, AdminMcpAccess.ClientId, StringComparison.Ordinal);

    private static bool IsAdminScope(string scope) => AdminMcpAccess.Scopes.Contains(scope, StringComparer.Ordinal);

    private static bool IsOrdinaryBrowserPrincipal(ClaimsPrincipal principal) =>
        string.Equals(principal.Identity?.AuthenticationType, BrowserSessionCookieService.Scheme, StringComparison.Ordinal) &&
        principal.HasClaim(static claim => string.Equals(claim.Type, JwtSecurityClaimNames.RefreshSessionId, StringComparison.Ordinal));

    private static bool HasResource(OpenIddictRequest request, Uri resource) =>
        request.GetResources() is [string requested] && string.Equals(requested, resource.AbsoluteUri, StringComparison.Ordinal);

    private static IResult Reject(string error, string? description = null) => HttpResults.Forbid(new AuthenticationProperties(new Dictionary<string, string?>(StringComparer.Ordinal) {
        [OpenIddictServerAspNetCoreConstants.Properties.Error] = error,
        [OpenIddictServerAspNetCoreConstants.Properties.ErrorDescription] = description,
    }), [Scheme]);

    private static IResult ReplyHtml(HttpContext context, string html, bool isRedirectPage = false) {
        context.Response.Headers.CacheControl = "no-store";
        // HTML form submissions need a same-origin Origin header without sending the OAuth query in Referer.
        context.Response.Headers["Referrer-Policy"] = isRedirectPage ? "no-referrer" : "strict-origin";
        string formAction = isRedirectPage ? "'none'" : "'self'";
        context.Response.Headers.ContentSecurityPolicy =
            $"default-src 'none'; img-src 'self'; style-src {RecipePluginConsentPage.StyleSource}; form-action {formAction}; frame-ancestors 'none'";
        return HttpResults.Content(html, "text/html; charset=utf-8");
    }

    public sealed class ConsentEndpoint;
}
