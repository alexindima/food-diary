using FoodDiary.Modules.Admin.Presentation.Filters;
using FoodDiary.Modules.Admin.Presentation.Mappings;
using Microsoft.AspNetCore.Authorization;
using FoodDiary.Presentation.Api.Extensions;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Admin.Presentation.Extensions;

public static class AdminPresentationServiceCollectionExtensions {
    public static IServiceCollection AddAdminPresentation(this IServiceCollection services) {
        services.AddScoped<AdminRecipeModerationHttpProcessor>();
        services.AddScoped<IAuthorizationHandler, FeatureAuthorizationHandler>();
        return services.AddPresentationAssembly(typeof(AdminPresentationServiceCollectionExtensions).Assembly);
    }
}
