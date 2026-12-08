using System.Security.Cryptography.X509Certificates;
using FoodDiary.Modules.Identity.Infrastructure.Persistence;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Web.Api.Options;
using static OpenIddict.Abstractions.OpenIddictConstants;

namespace FoodDiary.Web.Api.Extensions;

internal static class McpOAuthServiceCollectionExtensions {
    extension(IServiceCollection services) {
        public IServiceCollection AddMcpOAuthServer(McpOAuthServerSettings options, string[] resources, string[] scopes, bool development,
            Uri? primaryTokenOrigin = null) {
            Uri issuer = options.Issuer;
            Uri webOrigin = options.WebOrigin;
            Uri issuerTokenEndpoint = new(issuer, RecipePluginAccess.TokenPath);
            Uri[] tokenEndpoints = primaryTokenOrigin is null
                ? [issuerTokenEndpoint]
                : [new Uri(primaryTokenOrigin, RecipePluginAccess.TokenPath), issuerTokenEndpoint];
            services.AddAntiforgery();
            services.AddHttpContextAccessor();
            services.AddOpenIddict()
                .AddCore(core => core.UseEntityFrameworkCore().UseDbContext<IdentityDbContext>())
                .AddServer(server => {
                    server.SetIssuer(issuer)
                        .SetConfigurationEndpointUris(new Uri(issuer, "/.well-known/oauth-authorization-server"))
                        .SetJsonWebKeySetEndpointUris(new Uri(issuer, "/.well-known/jwks"))
                        .SetAuthorizationEndpointUris(new Uri(webOrigin, RecipePluginAccess.AuthorizationPath))
                        .SetTokenEndpointUris(tokenEndpoints)
                        .SetRevocationEndpointUris(new Uri(issuer, RecipePluginAccess.RevocationPath))
                        .AllowAuthorizationCodeFlow()
                        .AllowRefreshTokenFlow()
                        .RequireProofKeyForCodeExchange()
                        .RegisterScopes(scopes)
                        .RegisterResources(resources)
                        .SetAccessTokenLifetime(TimeSpan.FromMinutes(5))
                        .SetAuthorizationCodeLifetime(TimeSpan.FromMinutes(1))
                        .SetRefreshTokenLifetime(TimeSpan.FromDays(7));
                    server.Configure(settings => {
                        settings.Scopes.Remove(Scopes.OpenId);
                        settings.CodeChallengeMethods.Remove(CodeChallengeMethods.Plain);
                        settings.ClientAuthenticationMethods.Add("none");
                    });
                    AddCertificates(server, options, development);
                    OpenIddictServerAspNetCoreBuilder aspNetCore = server.UseAspNetCore()
                        .EnableAuthorizationEndpointPassthrough()
                        .EnableTokenEndpointPassthrough();
                    if (development && (string.Equals(issuer.Scheme, Uri.UriSchemeHttp, StringComparison.Ordinal) ||
                        string.Equals(webOrigin.Scheme, Uri.UriSchemeHttp, StringComparison.Ordinal))) {
                        aspNetCore.DisableTransportSecurityRequirement();
                    }
                })
                .AddValidation(validation => {
                    validation.UseLocalServer();
                    validation.AddAudiences(resources);
                    validation.EnableTokenEntryValidation();
                    validation.EnableAuthorizationEntryValidation();
                    validation.Configure(settings => settings.TokenValidationParameters.ClockSkew = TimeSpan.Zero);
                    validation.UseAspNetCore();
                });
            return services;
        }
    }

    private static void AddCertificates(OpenIddictServerBuilder builder, McpOAuthServerSettings options, bool development) {
        if (development && options.SigningCertificatePath is null && options.EncryptionCertificatePath is null) {
            builder.AddEphemeralSigningKey().AddEphemeralEncryptionKey();
            return;
        }

        builder.AddSigningCertificate(X509CertificateLoader.LoadPkcs12FromFile(
            options.SigningCertificatePath ?? throw new InvalidOperationException("Missing OAuth signing certificate."),
            options.SigningCertificatePassword, X509KeyStorageFlags.EphemeralKeySet));
        builder.AddEncryptionCertificate(X509CertificateLoader.LoadPkcs12FromFile(
            options.EncryptionCertificatePath ?? throw new InvalidOperationException("Missing OAuth encryption certificate."),
            options.EncryptionCertificatePassword, X509KeyStorageFlags.EphemeralKeySet));
    }
}
