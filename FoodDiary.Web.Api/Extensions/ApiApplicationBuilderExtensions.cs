using System.Diagnostics.CodeAnalysis;
using FoodDiary.Modules.Admin.Presentation.Extensions;
using FoodDiary.Modules.Ai.Presentation.Extensions;
using FoodDiary.Modules.Identity.Presentation.Extensions;
using FoodDiary.Modules.Identity.Presentation.Security;
using FoodDiary.Modules.McpIntegration.Presentation.Extensions;
using FoodDiary.Modules.Notifications.Presentation.Extensions;
using FoodDiary.Presentation.Api.Extensions;
using FoodDiary.Presentation.Api.Services.Deployment;
using FoodDiary.Presentation.Api.Telemetry;
using FoodDiary.Web.Api.Options;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Options;
using OpenTelemetry.Metrics;
using OpenTelemetry.Trace;

namespace FoodDiary.Web.Api.Extensions;

[ExcludeFromCodeCoverage]
public static class ApiApplicationBuilderExtensions {
    extension(WebApplication app) {
        public WebApplication UseApiPipeline() {
            app.Services.GetService<TracerProvider>();
            app.Services.GetService<MeterProvider>();
            app.UseMiddleware<DeploymentRealtimeDrainMiddleware>();
            app.UseMiddleware<RequestObservabilityMiddleware>();
            app.UseExceptionHandler();
            app.UseForwardedHeaders();
            app.UseRequestLocalization(options => options
                .SetDefaultCulture("en")
                .AddSupportedCultures("en", "ru")
                .AddSupportedUICultures("en", "ru"));
            app.UseMiddleware<SecurityHeadersMiddleware>();
            app.UseMiddleware<DevelopmentRuntimeHeadersMiddleware>();

            if (app.Environment.IsDevelopment()) {
                app.UseSwagger();
                app.UseSwaggerUI(options => options.UseRequestInterceptor(
                    "request => { request.headers['X-Requested-With'] = 'XMLHttpRequest'; return request; }"));
            } else {
                app.UseHsts();
            }

            if (app.Services.GetRequiredService<IOptions<ApiHttpsRedirectionOptions>>().Value.Enabled) {
                app.UseHttpsRedirection();
            }

            app.UseCors(ApiCompositionConstants.CorsPolicyName);
            app.UseAuthentication();
            RecipePluginOptions? plugin = app.Services.GetService<RecipePluginOptions>();
            AdminMcpOptions? adminMcp = app.Services.GetService<AdminMcpOptions>();
            Uri? adminMcpOrigin = adminMcp is null ? null : adminMcp.Issuer ?? plugin?.Issuer;
            app.UseMcpIntegration(plugin?.Issuer, adminMcpOrigin);
            app.UseRateLimiter();
            app.UseMiddleware<BrowserRequestProtectionMiddleware>();
            app.UseAuthorization();
            app.UseMiddleware<ImpersonationAccessGuardMiddleware>();
            app.UseMiddleware<HealthConsentMiddleware>();
            app.UseOutputCache();

            app.MapOperationalEndpoints();
            if (plugin is not null) {
                RecipePluginDraftClient? draftClient = plugin.AdditionalRedirectUri is { } draftCallback
                    ? new RecipePluginDraftClient(plugin.ClientId, draftCallback)
                    : null;
                app.MapRecipePluginOAuth(plugin.Issuer!, plugin.WebOrigin!, app.Services.GetService<AdminMcpAuthorizationSettings>(),
                    authorizationIssuer: adminMcp?.Issuer, primaryTokenOrigin: plugin.PrimaryTokenOrigin, draftClient: draftClient,
                    enableDiaryTools: plugin.EnableDiaryTools);
            }
            if (adminMcp is not null) {
                if (plugin is null && adminMcp.Issuer is { } adminIssuer) {
                    app.MapAdminMcpOAuth(adminIssuer, adminMcp.WebOrigin!, app.Services.GetRequiredService<AdminMcpAuthorizationSettings>());
                }
                app.MapAdminMcpConfirmation(adminMcp.AdminOrigin!, BrowserSessionCookieService.Scheme, adminMcp.OperatorUserId);
            }
            return app
                .MapPresentationApi()
                .MapIdentityPresentationHub(ApiCompositionConstants.CorsPolicyName)
                .MapNotificationsPresentationHub(ApiCompositionConstants.CorsPolicyName)
                .MapAiPresentationHub(ApiCompositionConstants.CorsPolicyName);
        }

        private void MapOperationalEndpoints() {
            app.MapHealthChecks("/health/live", new HealthCheckOptions {
                Predicate = ExcludeHealthChecks,
            }).WithMetadata(new SuppressRequestAccessLogAttribute());
            app.MapHealthChecks("/health/ready", new HealthCheckOptions {
                Predicate = IsReadyHealthCheck,
            }).WithMetadata(new SuppressRequestAccessLogAttribute());
        }
    }

    private static bool ExcludeHealthChecks(HealthCheckRegistration _) => false;

    private static bool IsReadyHealthCheck(HealthCheckRegistration check) => check.Tags.Contains("ready");
}
