using FoodDiary.Modules.Identity.Presentation.Options;
using FoodDiary.Web.Api.Options;

namespace FoodDiary.Web.Api.Extensions;

public static class ApiOptionsServiceCollectionExtensions {
    extension(IServiceCollection services) {
        internal IServiceCollection AddApiOptions() {
            services.AddOptions<PrivacyOptions>().BindConfiguration(PrivacyOptions.SectionName);
            return services
                .AddHostBoundaryOptions()
                .AddTelemetryAndAuthOptions();
        }

        private IServiceCollection AddHostBoundaryOptions() {
            services
                .AddOptions<ApiDataProtectionOptions>()
                .BindConfiguration(ApiDataProtectionOptions.SectionName)
                .Validate(ApiDataProtectionOptions.HasValidApplicationName,
                    "DataProtection:ApplicationName must not be empty.")
                .ValidateOnStart();
            services
                .AddOptions<ApiCorsOptions>()
                .BindConfiguration(ApiCorsOptions.SectionName)
                .Validate(ApiCorsOptions.HasValidOrigins,
                    "Cors:Origins must contain distinct canonical HTTP or HTTPS origins.")
                .ValidateOnStart();
            services
                .AddOptions<ApiForwardedHeadersOptions>()
                .BindConfiguration(ApiForwardedHeadersOptions.SectionName)
                .Validate(ApiForwardedHeadersOptions.HasValidForwardLimit,
                    "ForwardedHeaders:ForwardLimit must be greater than zero.")
                .Validate(ApiForwardedHeadersOptions.HasValidKnownProxies,
                    "ForwardedHeaders:KnownProxies must contain valid IP addresses.")
                .Validate(ApiForwardedHeadersOptions.HasValidKnownNetworks,
                    "ForwardedHeaders:KnownNetworks must contain valid CIDR entries.")
                .Validate(ApiForwardedHeadersOptions.HasValidAllowedHosts,
                    "ForwardedHeaders:AllowedHosts must contain distinct explicit host names without wildcards.")
                .ValidateOnStart();
            services
                .AddOptions<ApiHttpsRedirectionOptions>()
                .BindConfiguration(ApiHttpsRedirectionOptions.SectionName)
                .ValidateOnStart();
            services.AddRateLimitingOptions();
            services
                .AddOptions<ApiOutputCacheOptions>()
                .BindConfiguration(ApiOutputCacheOptions.SectionName)
                .Validate(ApiOutputCacheOptions.HasValidAdminAiUsage,
                    "OutputCache:AdminAiUsage:ExpirationSeconds must be greater than zero.")
                .Validate(ApiOutputCacheOptions.HasValidUserScoped,
                    "OutputCache:UserScoped:ExpirationSeconds must be greater than zero.")
                .ValidateOnStart();
            services
                .AddOptions<NotificationTestSchedulerOptions>()
                .BindConfiguration(NotificationTestSchedulerOptions.SectionName)
                .Validate(NotificationTestSchedulerOptions.HasValidMaxPending,
                    "NotificationTestScheduler:MaxPending must be greater than zero.")
                .ValidateOnStart();

            return services;
        }

        private void AddRateLimitingOptions() {
            services
                .AddOptions<ApiRateLimitingOptions>()
                .BindConfiguration(ApiRateLimitingOptions.SectionName)
                .Validate(ApiRateLimitingOptions.HasValidImages,
                    "RateLimiting:Images requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidAuth,
                    "RateLimiting:Auth requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidAuthConfiguration,
                    "RateLimiting:AuthConfiguration requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidLoginPolicies,
                    "RateLimiting:PasswordLogin/PasskeyLogin/GoogleLogin/TelegramLogin require positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidTelegramOperations,
                    "RateLimiting:TelegramOperations requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidSessionRestore,
                    "RateLimiting:SessionRestore requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidSessionLogout,
                    "RateLimiting:SessionLogout requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidAi,
                    "RateLimiting:Ai requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidWebhook,
                    "RateLimiting:Webhook requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidYooKassaWebhook,
                    "RateLimiting:YooKassaWebhook requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidClientTelemetry,
                    "RateLimiting:ClientTelemetry requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidMarketingAttribution,
                    "RateLimiting:MarketingAttribution requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidTestDelivery,
                    "RateLimiting:TestDelivery requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidWearable,
                    "RateLimiting:Wearable requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidFoodData,
                    "RateLimiting:FoodData requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidSecretVerification,
                    "RateLimiting:SecretVerification requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidBilling,
                    "RateLimiting:Billing requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .Validate(ApiRateLimitingOptions.HasValidExport,
                    "RateLimiting:Export requires positive PermitLimit/WindowSeconds and non-negative QueueLimit.")
                .ValidateOnStart();
        }

        private IServiceCollection AddTelemetryAndAuthOptions() {
            services
                .AddOptions<OpenTelemetryOptions>()
                .BindConfiguration(OpenTelemetryOptions.SectionName)
                .Validate(OpenTelemetryOptions.HasValidOtlpEndpoint,
                    "OpenTelemetry:Otlp:Endpoint must be a valid absolute URI when provided.")
                .ValidateOnStart();
            services
                .AddOptions<TelegramBotAuthOptions>()
                .BindConfiguration(TelegramBotAuthOptions.SectionName)
                .Validate(TelegramBotAuthOptions.HasValidApiSecret,
                    "TelegramBot:ApiSecret must be empty or at least 16 characters long.")
                .ValidateOnStart();

            services
                .AddOptions<ApiBuildInfoOptions>()
                .BindConfiguration(ApiBuildInfoOptions.SectionName)
                .Validate(ApiBuildInfoOptions.HasValidCommitSha,
                    "BuildInfo:CommitSha must be empty or shorter than 129 characters.")
                .Validate(ApiBuildInfoOptions.HasValidImageTag,
                    "BuildInfo:ImageTag must be empty or shorter than 257 characters.")
                .ValidateOnStart();

            return services;
        }
    }
}
