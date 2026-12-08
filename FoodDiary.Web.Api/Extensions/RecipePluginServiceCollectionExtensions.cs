using FoodDiary.Modules.McpIntegration.Presentation.Extensions;
using FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Plugin;
using FoodDiary.Modules.Recipes.Presentation.Plugin;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Web.Api.Options;
using OpenIddict.Abstractions;
using static OpenIddict.Abstractions.OpenIddictConstants;

namespace FoodDiary.Web.Api.Extensions;

internal static class RecipePluginServiceCollectionExtensions {
    extension(IServiceCollection services) {
        public IServiceCollection AddRecipePlugin(IConfiguration configuration, IHostEnvironment? environment) {
            bool development = environment?.IsDevelopment() == true;
            if (RecipePluginOptions.ReadEnabled(configuration, development) is not { } options) {
                return services;
            }
            Uri issuer = options.Issuer!;
            Uri webOrigin = options.WebOrigin!;
            services.AddSingleton(options);
            services.AddSingleton(new RecipePluginLinks(webOrigin));

            IMcpServerBuilder mcp;
            if (options.UseAdminMcpAuthorizationServer) {
                var admin = AdminMcpOptions.ReadEnabled(configuration, development);
                if (admin?.Issuer is not { } adminIssuer || admin.WebOrigin != webOrigin || adminIssuer == issuer) {
                    throw new InvalidOperationException("RecipePlugin requires a separate MCP origin and the same web origin as the standalone AdminMcp authorization server.");
                }
                mcp = services.AddMcpIntegrationPresentation(issuer, adminIssuer);
            } else {
                string resource = new Uri(issuer, RecipePluginAccess.ResourcePath).AbsoluteUri;
                var oauth = new McpOAuthServerSettings(issuer, webOrigin, options.SigningCertificatePath, options.SigningCertificatePassword,
                    options.EncryptionCertificatePath, options.EncryptionCertificatePassword);
                mcp = services.AddMcpOAuthServer(oauth, [resource], [.. RecipePluginAccess.Scopes], development)
                    .AddMcpIntegrationPresentation(issuer);
            }
            return mcp
                .WithTools<RecipePluginTools>()
                .WithTools<ShoppingListPluginTools>()
                .Services;
        }
    }

    extension(WebApplication app) {
        public async Task InitializeRecipePluginAsync(CancellationToken cancellationToken) {
            if (app.Services.GetService<RecipePluginOptions>() is not { } options) {
                return;
            }

            await using AsyncServiceScope scope = app.Services.CreateAsyncScope();
            IOpenIddictApplicationManager applications = scope.ServiceProvider.GetRequiredService<IOpenIddictApplicationManager>();
            string resource = new Uri(options.Issuer!, RecipePluginAccess.ResourcePath).AbsoluteUri;
            await RegisterAsync(applications, options.ClientId, options.RedirectUri!, "FoodDiary for ChatGPT", resource, cancellationToken,
                options.AdditionalRedirectUri);
            if (options.CodexClientId is { } codexClientId && options.CodexRedirectUri is { } codexRedirectUri) {
                await RegisterAsync(applications, codexClientId, codexRedirectUri, "FoodDiary for Codex", resource, cancellationToken);
            }
        }
    }

    private static async Task RegisterAsync(IOpenIddictApplicationManager applications, string clientId, Uri redirectUri,
        string displayName, string resource, CancellationToken cancellationToken, Uri? additionalRedirectUri = null) {
        string resourcePermission = Permissions.Prefixes.Resource + resource;
        var client = new OpenIddictApplicationDescriptor {
            ClientId = clientId,
            ClientType = ClientTypes.Public,
            DisplayName = displayName,
            RedirectUris = { redirectUri },
            Permissions = {
                Permissions.Endpoints.Authorization, Permissions.Endpoints.Token, Permissions.Endpoints.Revocation,
                Permissions.GrantTypes.AuthorizationCode, Permissions.GrantTypes.RefreshToken,
                Permissions.ResponseTypes.Code,
                resourcePermission,
            },
            Requirements = { Requirements.Features.ProofKeyForCodeExchange },
        };
        client.Permissions.UnionWith(RecipePluginAccess.Scopes.Select(static scope => Permissions.Prefixes.Scope + scope));
        if (additionalRedirectUri is not null) {
            client.RedirectUris.Add(additionalRedirectUri);
        }

        object? existing = await applications.FindByClientIdAsync(clientId, cancellationToken);
        if (existing is null) {
            await applications.CreateAsync(client, cancellationToken);
            return;
        }
        if (!await applications.ValidateRedirectUriAsync(existing, redirectUri.AbsoluteUri, cancellationToken)) {
            throw new InvalidOperationException("RecipePlugin callback differs from the registered OAuth client.");
        }
        IReadOnlyList<string> existingPermissions = await applications.GetPermissionsAsync(existing, cancellationToken);
        bool resourceIsCurrent = existingPermissions.Contains(resourcePermission, StringComparer.Ordinal);
        bool callbackIsCurrent = additionalRedirectUri is null ||
            await applications.ValidateRedirectUriAsync(existing, additionalRedirectUri.AbsoluteUri, cancellationToken);
        if (callbackIsCurrent && client.Permissions.SetEquals(existingPermissions)) {
            return;
        }

        var updated = new OpenIddictApplicationDescriptor();
        await applications.PopulateAsync(updated, existing, cancellationToken);
        if (!resourceIsCurrent) {
            ReplaceResourcePermission(updated, resourcePermission);
        }
        updated.Permissions.UnionWith([
            Permissions.Prefixes.Scope + RecipePluginAccess.ReadRecipesScope,
            Permissions.Prefixes.Scope + RecipePluginAccess.ReadShoppingListsScope,
            Permissions.Prefixes.Scope + RecipePluginAccess.UpdateShoppingListsScope,
        ]);
        if (!client.Permissions.SetEquals(updated.Permissions) || !client.Requirements.SetEquals(updated.Requirements) ||
            !string.Equals(updated.ClientType, ClientTypes.Public, StringComparison.Ordinal)) {
            throw new InvalidOperationException("The registered RecipePlugin client differs from the configured OAuth client.");
        }

        updated.RedirectUris.UnionWith(client.RedirectUris);
        await applications.UpdateAsync(existing, updated, cancellationToken);
    }

    private static void ReplaceResourcePermission(OpenIddictApplicationDescriptor updated, string resourcePermission) {
        string[] resourcePermissions = [.. updated.Permissions.Where(
            permission => permission.StartsWith(Permissions.Prefixes.Resource, StringComparison.Ordinal))];
        if (resourcePermissions is not [string previousPermission] ||
            !Uri.TryCreate(previousPermission[Permissions.Prefixes.Resource.Length..], UriKind.Absolute, out Uri? previousResource) ||
            !string.Equals(previousResource.AbsolutePath, RecipePluginAccess.ResourcePath, StringComparison.Ordinal)) {
            throw new InvalidOperationException("The registered RecipePlugin client does not have a single public MCP resource.");
        }

        updated.Permissions.Remove(previousPermission);
        updated.Permissions.Add(resourcePermission);
    }
}
