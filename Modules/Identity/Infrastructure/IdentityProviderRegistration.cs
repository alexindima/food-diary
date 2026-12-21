using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Infrastructure.Providers.Authentication;
using FoodDiary.Modules.Identity.Infrastructure.Providers.Options;
using System.Net;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;

namespace FoodDiary.Modules.Identity.Infrastructure;

public static class IdentityProviderRegistration {
    public static IServiceCollection AddIdentityProvider(this IServiceCollection services, IConfiguration configuration) {
        services.AddOptions<PasskeyProviderOptions>()
            .Bind(configuration.GetSection(PasskeyProviderOptions.SectionName))
            .Validate(PasskeyProviderOptions.IsValid, "Passkeys:Origin must be an HTTPS origin with no path or credentials.")
            .ValidateOnStart();
        services.AddScoped<IPasskeyProvider, PasskeyProvider>();
        services.AddOptions<FacebookAuthOptions>()
            .Bind(configuration.GetSection(FacebookAuthOptions.SectionName))
            .Validate(FacebookAuthOptions.IsValid,
                "Enabled Facebook login requires a numeric app ID, app secret, Graph API version and HTTPS callback URL.")
            .ValidateOnStart();
        services.AddHttpClient<IFacebookAuthProvider, FacebookAuthProvider>()
            .RemoveAllLoggers()
            .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler {
                AllowAutoRedirect = false,
                UseCookies = false,
            });
        services.AddOptions<GoogleAuthOptions>()
            .Bind(configuration.GetSection(GoogleAuthOptions.SectionName))
            .Validate(GoogleAuthOptions.HasValidClientId,
                "GoogleAuth:ClientId must be empty or contain at most 512 non-whitespace characters.")
            .ValidateOnStart();
        services.AddHttpClient<IGoogleCodeExchange, GoogleCodeExchange>()
            .RemoveAllLoggers()
            .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler {
                AllowAutoRedirect = false,
                UseCookies = false,
            });
        services.AddOptions<TelegramAuthOptions>()
            .Bind(configuration.GetSection(TelegramAuthOptions.SectionName))
            .Validate(TelegramAuthOptions.HasValidAuthTtl,
                "TelegramAuth:AuthTtlSeconds must be greater than zero.")
            .ValidateOnStart();
        services.TryAddSingleton(TimeProvider.System);
        services.AddOptions<TelegramClientOptions>().Bind(configuration.GetSection(TelegramClientOptions.SectionName))
            .Validate<IOptions<TelegramAuthOptions>>((options, auth) => TelegramClientOptions.HasCompatibleBot(options, auth.Value),
                "Enabled Telegram features require a valid bot token; registration requires login, and operations BotId must match the token.")
            .Validate(options => !options.OperationsEnabled || options.BotId > 0,
                "Enabled Telegram operations require a positive bot ID.")
            .ValidateOnStart();
        services.AddSingleton<ITelegramIdentityPolicy>(provider => provider.GetRequiredService<IOptions<TelegramClientOptions>>().Value);
        services.AddSingleton<ITelegramOperationPolicy>(provider => provider.GetRequiredService<IOptions<TelegramClientOptions>>().Value);
        services.AddOptions<TelegramOidcOptions>()
            .Bind(configuration.GetSection(TelegramOidcOptions.SectionName))
            .Validate(TelegramOidcOptions.IsValid,
                "Enabled Telegram OIDC requires a positive client ID, client secret and an HTTPS callback URL.")
            .Validate<IOptions<TelegramAuthOptions>>((options, auth) => TelegramOidcOptions.HasCompatibleBot(options, auth.Value),
                "Enabled Telegram OIDC must use the same bot identity as Mini App authentication.")
            .ValidateOnStart();
        services.AddSingleton<ITelegramOidcTokenValidator, TelegramOidcTokenValidator>();
        services.AddHttpClient(TelegramOidcTokenValidator.MetadataClientName, client => client.Timeout = TimeSpan.FromSeconds(20))
            .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler {
                AllowAutoRedirect = false,
                AutomaticDecompression = DecompressionMethods.All,
            });
        services.AddHttpClient<ITelegramOidcProvider, TelegramOidcProvider>(client => client.Timeout = TimeSpan.FromSeconds(20))
            .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
        services.AddSingleton<IGoogleTokenValidator, GoogleTokenValidator>();
        services.AddSingleton<ITelegramAuthValidator, TelegramAuthValidator>();
        services.AddSingleton<ITelegramLoginWidgetValidator, TelegramLoginWidgetValidator>();
        return services;
    }
}
