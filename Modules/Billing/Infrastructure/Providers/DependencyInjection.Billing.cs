using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Billing;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Options;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Stripe;

namespace FoodDiary.Modules.Billing.Infrastructure.Providers;

public static partial class DependencyInjection {
    public static IServiceCollection AddBillingIntegrations(
        this IServiceCollection services,
        IConfiguration configuration) {
        services.AddBillingIntegrationOptions(configuration);
        services.AddSingleton<ITelegramStarsBotAuthenticator, TelegramStarsBotAuthenticator>();
        services.AddHttpClient<TelegramStarsBillingGateway>(client => client.Timeout = TimeSpan.FromSeconds(8)).RemoveAllLoggers();
        services.AddScoped<IBillingProviderGateway>(sp => sp.GetRequiredService<TelegramStarsBillingGateway>());
        services.AddHttpClient<IBillingTelegramMessageSender, TelegramBillingMessageSender>(client => client.Timeout = TimeSpan.FromSeconds(8))
            .ConfigurePrimaryHttpMessageHandler(static () => new SocketsHttpHandler { AllowAutoRedirect = false })
            .RemoveAllLoggers();
        services.AddSingleton<IBillingPublicConfigProvider, BillingPublicConfigProvider>();
        services.AddScoped<IStripeClient>(static sp => {
            StripeOptions options = sp.GetRequiredService<IOptions<StripeOptions>>().Value;
            string apiKey = string.IsNullOrWhiteSpace(options.SecretKey)
                ? "sk_not_configured"
                : options.SecretKey;
            return new StripeClient(apiKey);
        });
        services.AddScoped<StripeBillingGateway>();
        services.AddScoped<IStripeSubscriptionReader>(sp => sp.GetRequiredService<StripeBillingGateway>());
        services.AddScoped<IBillingProviderGateway>(sp => sp.GetRequiredService<StripeBillingGateway>());
        services.AddHttpClient<PaddleBillingGateway>(client => client.Timeout = TimeSpan.FromSeconds(30))
            .RemoveAllLoggers();
        services.AddHttpClient<PaddleNotificationRecoveryService>(client => client.Timeout = TimeSpan.FromSeconds(30))
            .RemoveAllLoggers();
        services.AddScoped<IPaddleNotificationRecoveryGateway>(sp => sp.GetRequiredService<PaddleNotificationRecoveryService>());
        services.AddScoped<IBillingProviderGateway>(sp => sp.GetRequiredService<PaddleBillingGateway>());
        services.AddHttpClient<YooKassaBillingGateway>(client => client.Timeout = TimeSpan.FromSeconds(30))
            .RemoveAllLoggers();
        services.AddScoped<IBillingProviderGateway>(sp => sp.GetRequiredService<YooKassaBillingGateway>());
        services.AddScoped<IBillingRecurringProviderGateway>(sp => sp.GetRequiredService<YooKassaBillingGateway>());
        services.AddScoped<IBillingProviderGatewayAccessor, ConfigurableBillingProviderGatewayAccessor>();
        return services;
    }
}
