using System.Security.Cryptography;
using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.McpIntegration.Presentation.Admin;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Presentation.Api.Policies;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using ModelContextProtocol.AspNetCore;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;
using OpenIddict.Abstractions;
using OpenIddict.Validation.AspNetCore;

namespace FoodDiary.Modules.McpIntegration.Presentation.Extensions;

public static class McpIntegrationPresentationExtensions {
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    extension(IServiceCollection services) {
        public IMcpServerBuilder AddMcpIntegrationPresentation(Uri issuer, Uri? adminOrigin = null, bool enableDiaryTools = false) {
            string metadata = new Uri(issuer, RecipePluginAccess.ResourceMetadataPath).AbsoluteUri;
            string adminMetadata = new Uri(adminOrigin ?? issuer, AdminMcpAccess.ResourceMetadataPath).AbsoluteUri;
            return services.AddMcpServer()
                .WithHttpTransport(transport => transport.SessionMode = HttpServerSessionMode.Stateless)
                .WithRequestFilters(filters => filters
                    .AddListToolsFilter(next => async (context, cancellationToken) => {
                        ListToolsResult result = await next(context, cancellationToken);
                        HttpContext http = context.Services!.GetRequiredService<IHttpContextAccessor>().HttpContext!;
                        bool isAdmin = http.Features.Get<AdminMcpOperator>() is not null;
                        result.Tools = [.. result.Tools.Where(tool => isAdmin
                            ? AdminMcpTools.ScopeFor(tool.Name) is { } scope && http.User.HasScope(scope)
                            : RecipePluginAccess.ScopeFor(tool.Name) is { } recipeScope &&
                              (recipeScope is RecipePluginAccess.RecipeScope or RecipePluginAccess.ShoppingListScope || http.User.HasScope(recipeScope)))];
                        return result;
                    })
                    .AddCallToolFilter(next => (context, cancellationToken) =>
                        FilterCallAsync(context, next, metadata, adminMetadata, enableDiaryTools, cancellationToken)));
        }
    }

    extension(WebApplication app) {
        public WebApplication UseMcpIntegration(Uri? recipeOrigin, Uri? adminOrigin) {
            if (recipeOrigin is not null) {
                app.UseWhen(context => context.Request.Path.StartsWithSegments(RecipePluginAccess.ResourcePath, StringComparison.OrdinalIgnoreCase),
                    branch => branch.Use((context, next) => AuthenticateAsync(context, next, recipeOrigin, isAdmin: false, context.RequestAborted)));
                app.MapMcp(RecipePluginAccess.ResourcePath).RequireHost(recipeOrigin.Authority).AllowAnonymous();
            }
            if (adminOrigin is not null) {
                app.UseWhen(context => context.Request.Path.StartsWithSegments(AdminMcpAccess.ResourcePath, StringComparison.OrdinalIgnoreCase),
                    branch => branch.Use((context, next) => AuthenticateAsync(context, next, adminOrigin, isAdmin: true, context.RequestAborted)));
                app.MapMcp(AdminMcpAccess.ResourcePath).RequireHost(adminOrigin.Authority).AllowAnonymous().ExcludeFromDescription();
            }
            return app;
        }
    }

    private static async Task AuthenticateAsync(
        HttpContext context, RequestDelegate next, Uri issuer, bool isAdmin, CancellationToken cancellationToken) {
        string origin = context.Request.Headers.Origin.ToString();
        if (origin.Length > 0 && !string.Equals(origin, issuer.GetLeftPart(UriPartial.Authority), StringComparison.Ordinal)) {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
        AuthenticateResult result = await context.AuthenticateAsync(OpenIddictValidationAspNetCoreDefaults.AuthenticationScheme);
        string resourcePath = isAdmin ? AdminMcpAccess.ResourcePath : RecipePluginAccess.ResourcePath;
        if (!result.Succeeded || result.Principal is not { } principal ||
            !principal.HasAudience(new Uri(issuer, resourcePath).AbsoluteUri)) {
            Challenge(context, issuer, isAdmin);
            return;
        }
        if (isAdmin) {
            IAdminMcpAuthorization authorization = context.RequestServices.GetRequiredService<IAdminMcpAuthorization>();
            if (await authorization.GetCurrentOperatorAsync(principal, cancellationToken) is not { } operatorId) {
                Challenge(context, issuer, isAdmin);
                return;
            }
            context.Features.Set(new AdminMcpOperator(operatorId));
            context.Response.Headers.CacheControl = "no-store";
        } else {
            IDelegatedAccessTokenValidator validator = context.RequestServices.GetRequiredService<IDelegatedAccessTokenValidator>();
            if (!await validator.IsCurrentAsync(principal, cancellationToken)) {
                Challenge(context, issuer, isAdmin);
                return;
            }
            context.Response.Headers.CacheControl = "no-store";
        }
        context.User = principal;
        await next(context);
    }

    private static void Challenge(HttpContext context, Uri issuer, bool isAdmin) {
        string metadata = isAdmin ? AdminMcpAccess.ResourceMetadataPath : RecipePluginAccess.ResourceMetadataPath;
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        string challenge = "Bearer resource_metadata=\"" + new Uri(issuer, metadata).AbsoluteUri + "\"";
        if (isAdmin) {
            context.Response.Headers.CacheControl = "no-store";
            if (context.Request.Headers.Authorization.ToString().StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)) {
                challenge += ", error=\"invalid_token\", error_description=\"FoodDiary Admin MCP access expired or is no longer valid. " +
                    "Reconnect fooddiary-admin in Codex.\"";
            }
        }
        context.Response.Headers.WWWAuthenticate = challenge;
    }

    private static async ValueTask<CallToolResult> FilterCallAsync(
        RequestContext<CallToolRequestParams> context,
        McpRequestHandler<CallToolRequestParams, CallToolResult> next,
        string metadata, string adminMetadata, bool enableDiaryTools, CancellationToken cancellationToken) {
        IServiceProvider services = context.Services!;
        HttpContext http = services.GetRequiredService<IHttpContextAccessor>().HttpContext!;
        bool isAdmin = http.Features.Get<AdminMcpOperator>() is not null;
        if (context.Params?.Name is not { } name ||
            (isAdmin ? AdminMcpTools.ScopeFor(name) : RecipePluginAccess.ScopeFor(name)) is not { } scope) {
            return Error("This tool is unavailable.");
        }
        bool diary = !isAdmin && RecipePluginAccess.IsDiaryScope(scope);
        if (diary && !enableDiaryTools) {
            return Error("This tool is unavailable.");
        }

        ClaimsPrincipal user = http.User;
        if (!user.HasScope(scope)) {
            CallToolResult insufficient = Error("This operation needs additional FoodDiary permission.");
            insufficient.Meta = new JsonObject {
                ["mcp/www_authenticate"] = new JsonArray(JsonValue.Create(
                    "Bearer resource_metadata=\"" + (isAdmin ? adminMetadata : metadata) + "\", error=\"insufficient_scope\", scope=\"" + scope + "\"")),
            };
            return insufficient;
        }
        if (diary) {
            IUserPrivacyStateReader privacy = services.GetRequiredService<IUserPrivacyStateReader>();
            UserPrivacyStateModel? state = await privacy.GetAsync(new UserId(RecipePluginAccess.GetOwner(user)), cancellationToken);
            if (state?.HealthAcceptedAtUtc is null || (state.HealthDeclinedAtUtc is { } declined && declined >= state.HealthAcceptedAtUtc)) {
                return Error("Review your health data processing choices in FoodDiary privacy settings.");
            }
            http.Features.Set(new RecipePluginDiaryConsent(state.AiAcceptedAtUtc is not null));
        }

        if (isAdmin || name is not (RecipePluginAccess.RecipeTool or RecipePluginAccess.RecipeWithCoverTool or
                RecipePluginAccess.ShoppingListTool or RecipePluginAccess.AddShoppingItemsTool or RecipePluginAccess.CreateProductTool)) {
            return await next(context, cancellationToken);
        }

        Guid owner = RecipePluginAccess.GetOwner(user);
        return await HandleIdempotentWriteAsync(context, next, services.GetRequiredService<IIdempotencyStore>(),
            name, owner, cancellationToken);
    }

    private static async ValueTask<CallToolResult> HandleIdempotentWriteAsync(
        RequestContext<CallToolRequestParams> context,
        McpRequestHandler<CallToolRequestParams, CallToolResult> next,
        IIdempotencyStore store,
        string tool, Guid owner, CancellationToken cancellationToken) {
        byte[] arguments = tool is RecipePluginAccess.RecipeWithCoverTool or RecipePluginAccess.CreateProductTool
            ? SerializeFileArguments(context.Params!)
            : JsonSerializer.SerializeToUtf8Bytes(context.Params!.Arguments, Json);
        string hash = Convert.ToHexString(SHA256.HashData(arguments));
        string key = $"recipe-plugin:{owner:N}:{tool}:{hash}";
        var retention = TimeSpan.FromDays(1);
        IdempotencyReservation reservation = await store.ReserveAsync(key, hash, retention,
            TimeSpan.FromMinutes(5), cancellationToken);
        if (reservation is IdempotencyReservation.Replay { Body: { } body }) {
            return JsonSerializer.Deserialize<CallToolResult>(body, Json) ??
                Error("FoodDiary could not read the result of the previous save.");
        }
        if (reservation is not IdempotencyReservation.Acquired acquired) {
            return Error("FoodDiary is already processing this save. Retry with the same details.");
        }

        CallToolResult result;
        bool handlerCompleted = false;
        try {
            result = await next(context, cancellationToken);
            handlerCompleted = true;
        } finally {
            if (!handlerCompleted) {
                await store.ReleaseAsync(key, hash, acquired.Token, CancellationToken.None);
            }
        }
        if (result.IsError == true) {
            await store.ReleaseAsync(key, hash, acquired.Token, CancellationToken.None);
        } else {
            await store.CompleteAsync(key, hash, acquired.Token, StatusCodes.Status201Created,
                JsonSerializer.Serialize(result, Json), location: null, retention, cancellationToken: CancellationToken.None);
        }
        return result;
    }

    private static byte[] SerializeFileArguments(CallToolRequestParams parameters) {
        JsonNode? operation = JsonSerializer.SerializeToNode(parameters.Arguments, Json);
        // ChatGPT can refresh the signed URL for the same file between attempts.
        if (operation?["cover"] is JsonObject cover) {
            operation["cover"] = cover["file_id"]?.DeepClone();
        }
        if (operation?["photos"] is JsonArray photos && photos.All(static photo => photo is JsonObject)) {
            operation["photos"] = new JsonArray([.. photos.Select(static photo => photo!["file_id"]?.DeepClone())]);
        }
        return JsonSerializer.SerializeToUtf8Bytes(operation, Json);
    }

    private static CallToolResult Error(string message) => new() {
        IsError = true,
        Content = [new TextContentBlock { Text = message }],
    };
}
