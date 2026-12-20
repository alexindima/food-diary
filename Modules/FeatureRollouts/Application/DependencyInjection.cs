using FoodDiary.Mediator;
using FoodDiary.Modules.FeatureRollouts.Application.Services;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.FeatureRollouts.Application;

public static class DependencyInjection {
    public static IServiceCollection AddFeatureRolloutsApplication(this IServiceCollection services) {
        services.AddFoodDiaryMediator(configuration =>
            configuration.RegisterServicesFromAssembly(typeof(DependencyInjection).Assembly));
        services.AddSingleton<FeatureCatalog>();
        return services;
    }
}
