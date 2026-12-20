using FoodDiary.Presentation.Api.Extensions;
using FoodDiary.Modules.Identity.Presentation.Services;
using FoodDiary.Modules.Identity.Presentation.Security;
using FoodDiary.Modules.Identity.Presentation.Filters;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.Identity.Presentation.Extensions;

public static class IdentityPresentationServiceCollectionExtensions {
    public static IServiceCollection AddIdentityPresentation(this IServiceCollection services) {
        services.AddScoped<AuthenticationCookieResultFilter>();
        services.AddScoped<RefreshTokenCookieService>();
        services.AddScoped<BrowserSessionCookieService>();
        services.AddScoped<FacebookBrowserState>();
        services.AddScoped<IDelegatedAccessTokenValidator, DelegatedAccessTokenValidator>();
        services.AddScoped<IAuthorizationHandler, AdminSessionAuthorizationHandler>();
        services.AddAuthorization(options => options.AddPolicy(PresentationPolicyNames.ConfirmAdminCredentialsPolicyName,
            policy => policy.RequireAuthenticatedUser().AddRequirements(new AdminSessionAuthorizationHandler.CredentialChangeRequirement())));
        services.AddScoped<ImpersonationCookieService>();
        services.AddScoped<TelegramBrowserBindingHttpProcessor>();
        services.AddScoped<TelegramBotSecretAuthorizationFilter>();
        services.AddScoped<IEmailVerificationNotifier, EmailVerificationNotifier>();
        services.Configure<MvcOptions>(options => options.Filters.AddService<AuthenticationCookieResultFilter>());
        return services.AddPresentationAssembly(typeof(IdentityPresentationServiceCollectionExtensions).Assembly);
    }
}
