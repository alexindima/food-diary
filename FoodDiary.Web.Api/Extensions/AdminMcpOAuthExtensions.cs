using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Presentation.Security;
using FoodDiary.Modules.McpIntegration.Presentation.Admin;
using FoodDiary.Modules.McpIntegration.Presentation.Extensions;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Web.Api.Options;
using OpenIddict.Abstractions;
using static OpenIddict.Abstractions.OpenIddictConstants;

namespace FoodDiary.Web.Api.Extensions;

internal static class AdminMcpOAuthExtensions {
    extension(IServiceCollection services) {
        public IServiceCollection AddAdminMcpOAuth(IConfiguration configuration, IHostEnvironment? environment) {
            bool development = environment?.IsDevelopment() == true;
            if (AdminMcpOptions.ReadEnabled(configuration, development) is not { } options) {
                return services;
            }
            var recipe = RecipePluginOptions.ReadEnabled(configuration, development);
            if (options.Issuer is not null && recipe is { UseAdminMcpAuthorizationServer: false }) {
                throw new InvalidOperationException("RecipePlugin must explicitly share the standalone AdminMcp authorization server when both are enabled.");
            }
            Uri issuer = options.Issuer ?? recipe?.Issuer ??
                throw new InvalidOperationException("AdminMcp requires a standalone issuer or the existing FoodDiary OAuth issuer.");
            if (recipe is not null && (string.Equals(AdminMcpAccess.ClientId, recipe.ClientId, StringComparison.Ordinal) ||
                string.Equals(AdminMcpAccess.ClientId, recipe.CodexClientId, StringComparison.Ordinal))) {
                throw new InvalidOperationException("The AdminMcp OAuth client ID is reserved for the administrative integration.");
            }

            Uri resource = new(issuer, AdminMcpAccess.ResourcePath);
            services.AddSingleton(options);
            services.AddSingleton(new AdminMcpAuthorizationSettings(resource, options.OperatorUserId, options.RedirectUri!,
                options.ResolveGrantLifetime(production: environment?.IsProduction() == true)));
            services.AddSingleton(new AdminMcpLinks(options.AdminOrigin!));
            services.AddScoped<AdminMcpAuthorization>();
            services.AddScoped<IAdminMcpAuthorization>(provider => provider.GetRequiredService<AdminMcpAuthorization>());
            services = services.AddAdminDashboardSmoke(configuration, options.OperatorUserId, options.WebOrigin ?? recipe!.WebOrigin!, development);
            if (options.Issuer is not null) {
                var oauth = new McpOAuthServerSettings(issuer, options.WebOrigin!, options.SigningCertificatePath, options.SigningCertificatePassword,
                    options.EncryptionCertificatePath, options.EncryptionCertificatePassword);
                if (recipe is not null) {
                    string recipeResource = new Uri(recipe.Issuer!, RecipePluginAccess.ResourcePath).AbsoluteUri;
                    return services.AddMcpOAuthServer(oauth, [resource.AbsoluteUri, recipeResource],
                            [.. AdminMcpAccess.Scopes, .. RecipePluginAccess.Scopes],
                            development, recipe.PrimaryTokenOrigin)
                        .AddMcpServer()
                        .WithTools<AdminMcpTools>()
                        .Services;
                }
                return services.AddMcpOAuthServer(oauth, [resource.AbsoluteUri], [.. AdminMcpAccess.Scopes], development)
                    .AddMcpIntegrationPresentation(issuer)
                    .WithTools<AdminMcpTools>()
                    .Services;
            }
            services.AddOpenIddict()
                .AddServer(server => server.RegisterResources(resource))
                .AddValidation(validation => validation.AddAudiences(resource.AbsoluteUri));
            return services.AddMcpServer().WithTools<AdminMcpTools>().Services;
        }
    }

    private static async Task EnsureAdminScopesAsync(
        IOpenIddictScopeManager scopes, string resource, CancellationToken cancellationToken) {
        foreach (string name in AdminMcpAccess.Scopes) {
            if (await scopes.FindByNameAsync(name, cancellationToken) is null) {
                await scopes.CreateAsync(new OpenIddictScopeDescriptor { Name = name, Resources = { resource } }, cancellationToken);
            }
        }
    }

    extension(WebApplication app) {
        public async Task InitializeAdminMcpOAuthAsync(CancellationToken cancellationToken) {
            if (app.Services.GetService<AdminMcpOptions>() is not { } options) {
                return;
            }

            await using AsyncServiceScope scope = app.Services.CreateAsyncScope();
            string resource = scope.ServiceProvider.GetRequiredService<AdminMcpAuthorizationSettings>().Resource.AbsoluteUri;
            IOpenIddictScopeManager scopes = scope.ServiceProvider.GetRequiredService<IOpenIddictScopeManager>();
            await EnsureAdminScopesAsync(scopes, resource, cancellationToken);

            IOpenIddictApplicationManager applications = scope.ServiceProvider.GetRequiredService<IOpenIddictApplicationManager>();
            var client = new OpenIddictApplicationDescriptor {
                ClientId = AdminMcpAccess.ClientId,
                ClientType = ClientTypes.Public,
                DisplayName = "FoodDiary Admin for Codex",
                RedirectUris = { options.RedirectUri! },
                Permissions = {
                    Permissions.Endpoints.Authorization, Permissions.Endpoints.Token, Permissions.Endpoints.Revocation,
                    Permissions.GrantTypes.AuthorizationCode, Permissions.GrantTypes.RefreshToken,
                    Permissions.ResponseTypes.Code, Permissions.Prefixes.Resource + resource,
                },
                Requirements = { Requirements.Features.ProofKeyForCodeExchange },
            };
            client.Permissions.UnionWith(AdminMcpAccess.Scopes.Select(name => Permissions.Prefixes.Scope + name));
            if (await applications.FindByClientIdAsync(AdminMcpAccess.ClientId, cancellationToken) is not { } current) {
                await applications.CreateAsync(client, cancellationToken);
                return;
            }
            if (!string.Equals(await applications.GetClientTypeAsync(current, cancellationToken), ClientTypes.Public, StringComparison.Ordinal) ||
                !client.Requirements.SetEquals(await applications.GetRequirementsAsync(current, cancellationToken)) ||
                (await applications.GetRedirectUrisAsync(current, cancellationToken)) is not [string redirect] ||
                !string.Equals(redirect, options.RedirectUri!.AbsoluteUri, StringComparison.Ordinal)) {
                throw new InvalidOperationException("The registered AdminMcp client differs from the configured OAuth client.");
            }
            IReadOnlyList<string> registeredPermissions = await applications.GetPermissionsAsync(current, cancellationToken);
            if (client.Permissions.SetEquals(registeredPermissions)) {
                return;
            }

            var previousPermissions = new HashSet<string>(client.Permissions, StringComparer.Ordinal);
            previousPermissions.Remove(Permissions.Prefixes.Scope + AdminMcpAccess.ApplyPremiumScope);
            bool isPreviousRegistration = previousPermissions.SetEquals(registeredPermissions);
            previousPermissions.Remove(Permissions.Prefixes.Scope + AdminMcpAccess.ReadMailScope);
            isPreviousRegistration |= previousPermissions.SetEquals(registeredPermissions);
            previousPermissions.Remove(Permissions.Prefixes.Scope + AdminMcpAccess.ReadFeedbackScope);
            isPreviousRegistration |= previousPermissions.SetEquals(registeredPermissions);
            previousPermissions.ExceptWith(new[] {
                AdminMcpAccess.ReadSupportScope, AdminMcpAccess.ReadReportsScope,
                AdminMcpAccess.RunSmokeScope, AdminMcpAccess.CreateQaAccountScope,
            }.Select(name => Permissions.Prefixes.Scope + name));
            if (!isPreviousRegistration && !previousPermissions.SetEquals(registeredPermissions)) {
                throw new InvalidOperationException("The registered AdminMcp client differs from the configured OAuth client.");
            }

            var updatedClient = new OpenIddictApplicationDescriptor();
            await applications.PopulateAsync(updatedClient, current, cancellationToken);
            updatedClient.Permissions.UnionWith(client.Permissions);
            await applications.UpdateAsync(current, updatedClient, cancellationToken);
        }
    }
}
