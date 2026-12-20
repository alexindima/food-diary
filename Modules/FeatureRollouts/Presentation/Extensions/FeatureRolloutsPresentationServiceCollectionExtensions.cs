using FoodDiary.Modules.FeatureRollouts.Presentation.Filters;
using FoodDiary.Presentation.Api.Extensions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.FeatureRollouts.Presentation.Extensions;

public static class FeatureRolloutsPresentationServiceCollectionExtensions {
    public static IServiceCollection AddFeatureRolloutsPresentation(this IServiceCollection services) {
        services.AddScoped<IAuthorizationHandler, FeatureAuthorizationHandler>();
        return services.AddPresentationAssembly(typeof(FeatureRolloutsPresentationServiceCollectionExtensions).Assembly);
    }
}
