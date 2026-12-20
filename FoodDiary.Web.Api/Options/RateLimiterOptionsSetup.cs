using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Net;
using System.Threading.RateLimiting;
using FoodDiary.Presentation.Api.Extensions;
using FoodDiary.Modules.Billing.Presentation;
using FoodDiary.Modules.Identity.Presentation.Options;
using FoodDiary.Modules.Identity.Presentation.Security;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Presentation.Api.Security;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;
using FoodDiary.Web.Api.Extensions;

namespace FoodDiary.Web.Api.Options;

[ExcludeFromCodeCoverage]
public sealed class RateLimiterOptionsSetup(IOptions<ApiRateLimitingOptions> rateLimitingOptions)
    : IConfigureOptions<RateLimiterOptions> {
    public void Configure(RateLimiterOptions options) {
        ApiRateLimitingOptions settings = rateLimitingOptions.Value;

        options.OnRejected = async (context, cancellationToken) => {
            HttpContext httpContext = context.HttpContext;
            httpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
            if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out TimeSpan retryAfter)) {
                double seconds = Math.Ceiling(retryAfter.TotalSeconds);
                httpContext.Response.Headers.RetryAfter = Math.Max(1, seconds).ToString(CultureInfo.InvariantCulture);
            }
            ApiTelemetry.RateLimitRejectionCounter.Add(
                1,
                new KeyValuePair<string, object?>("http.request.method", httpContext.Request.Method),
                new KeyValuePair<string, object?>("url.path", TelemetryPrivacyProcessor.ResolveRouteLabel(httpContext)));

            await httpContext.Response.WriteAsJsonAsync(new ApiErrorHttpResponse(
                "RateLimit.Exceeded",
                "Too many requests. Try again later.",
                httpContext.TraceIdentifier), cancellationToken);
        };

        ConfigureSignInPolicies(options, settings);
        options.AddPolicy<string>(PresentationPolicyNames.TelegramOperationsRateLimitPolicyName, context =>
            CreateTelegramOperationsPartition(settings, context));
        options.AddPolicy<string>(PresentationPolicyNames.AuthConfigurationRateLimitPolicyName, context =>
            CreatePartition(settings.Auth, $"auth-configuration:{GetPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.SessionRestoreRateLimitPolicyName, context =>
            CreatePartition(settings.SessionRestore, $"session-restore:{GetPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.SessionLogoutRateLimitPolicyName, context =>
            CreatePartition(settings.SessionLogout, $"session-logout:{GetPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.ImagesRateLimitPolicyName, context =>
            CreatePartition(settings.Images, $"images:{GetPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.AiRateLimitPolicyName, context =>
            CreatePartition(settings.Ai, $"ai:{GetPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.WebhookRateLimitPolicyName, context =>
            CreateWebhookPartition(settings, context));
        options.AddPolicy<string>(PresentationPolicyNames.ClientTelemetryRateLimitPolicyName, context =>
            CreatePartition(settings.ClientTelemetry, $"client-telemetry:{GetPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.MarketingAttributionRateLimitPolicyName, context =>
            CreatePartition(settings.MarketingAttribution, $"marketing-attribution:{GetPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.TestDeliveryRateLimitPolicyName, context =>
            CreatePartition(settings.TestDelivery, $"test-delivery:{GetPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.WearableRateLimitPolicyName, context =>
            CreatePartition(settings.Wearable, $"wearable:{GetPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.FoodDataRateLimitPolicyName, context =>
            CreatePartition(settings.FoodData, $"food-data:{GetPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.SecretVerificationRateLimitPolicyName, context =>
            CreatePartition(settings.SecretVerification, $"secret-verification:{GetPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.BillingRateLimitPolicyName, context =>
            CreatePartition(settings.Billing, $"billing:{GetPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.ExportRateLimitPolicyName, context =>
            CreatePartition(settings.Export, $"export:{GetPartitionKey(context)}"));
    }

    private static void ConfigureSignInPolicies(RateLimiterOptions options, ApiRateLimitingOptions settings) {
        options.AddPolicy<string>(PresentationPolicyNames.AuthRateLimitPolicyName, context =>
            CreatePartition(settings.Auth, $"auth:{context.GetEndpoint()?.DisplayName}:{GetPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.PasswordLoginRateLimitPolicyName, context =>
            CreatePartition(settings.PasswordLogin, $"password-login:{GetIpPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.PasskeyLoginRateLimitPolicyName, context =>
            CreatePartition(settings.PasskeyLogin, $"passkey-login:{GetIpPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.GoogleLoginRateLimitPolicyName, context =>
            CreatePartition(settings.GoogleLogin, $"google-login:{GetIpPartitionKey(context)}"));
        options.AddPolicy<string>(PresentationPolicyNames.TelegramLoginRateLimitPolicyName, context =>
            CreatePartition(settings.TelegramLogin, $"telegram-login:{GetIpPartitionKey(context)}"));
    }

    private static RateLimitPartition<string> CreatePartition(
        ApiRateLimitingOptions.FixedWindowPolicyOptions settings,
        string partitionKey) {
        return RateLimitPartition.GetFixedWindowLimiter(
            partitionKey,
            _ => new FixedWindowRateLimiterOptions {
                PermitLimit = settings.PermitLimit,
                Window = TimeSpan.FromSeconds(settings.WindowSeconds),
                QueueLimit = settings.QueueLimit,
                QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
                AutoReplenishment = true,
            });
    }

    private static RateLimitPartition<string> CreateWebhookPartition(
        ApiRateLimitingOptions settings,
        HttpContext context) {
        string? provider = context.Request.RouteValues["provider"]?.ToString();
        return BillingWebhookHttpProcessor.IsYooKassaProvider(provider)
            ? CreateYooKassaWebhookPartition(settings, context)
            : CreatePartition(settings.Webhook, $"webhook:{GetPartitionKey(context)}");
    }

    private static RateLimitPartition<string> CreateTelegramOperationsPartition(ApiRateLimitingOptions settings, HttpContext context) {
        string expectedSecret = context.RequestServices.GetRequiredService<IOptions<TelegramBotAuthOptions>>().Value.ApiSecret;
        string providedSecret = context.Request.Headers[TelegramBotSecretAuthorizationFilter.SecretHeaderName].ToString();
        bool verified = !string.IsNullOrWhiteSpace(expectedSecret) && SecretComparison.FixedTimeEquals(expectedSecret, providedSecret);
        return CreatePartition(
            verified ? settings.TelegramOperations : settings.Auth,
            $"telegram-operations:{verified}:{context.GetEndpoint()?.DisplayName}:{GetIpPartitionKey(context)}");
    }

    private static RateLimitPartition<string> CreateYooKassaWebhookPartition(
        ApiRateLimitingOptions settings,
        HttpContext context) =>
        BillingWebhookHttpProcessor.IsTrustedYooKassaSource(context.Connection.RemoteIpAddress)
            ? CreatePartition(settings.YooKassaWebhook, "webhook:provider:yookassa")
            : CreatePartition(settings.Webhook, $"webhook:yookassa:untrusted:{GetPartitionKey(context)}");

    private static string GetPartitionKey(HttpContext context) {
        Guid? userId = context.User.GetUserGuid();
        if (userId.HasValue && userId.Value != Guid.Empty) {
            return $"user:{userId.Value:D}";
        }

        return GetIpPartitionKey(context);
    }

    private static string GetIpPartitionKey(HttpContext context) {
        IPAddress? address = context.Connection.RemoteIpAddress;
        if (address?.IsIPv4MappedToIPv6 == true) {
            address = address.MapToIPv4();
        }
        return $"ip:{address?.ToString() ?? "unknown"}";
    }
}
