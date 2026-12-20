using FoodDiary.Modules.FeatureRollouts.Application;
using FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Common;
using FoodDiary.Modules.FeatureRollouts.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Persistence.Abstractions;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FoodDiary.Modules.FeatureRollouts.Infrastructure;

public static class FeatureRolloutsModuleRegistration {
    public static IServiceCollection AddFeatureRolloutsModule(this IServiceCollection services) =>
        services.AddFeatureRolloutsApplication().AddFeatureRolloutsPersistence();

    public static IServiceCollection AddFeatureRolloutsPersistence(this IServiceCollection services) {
        services.AddScoped(static provider => provider.GetRequiredService<IModuleContextFactory>()
            .CreateModuleContext<FeatureRolloutsDbContext>(static options => new FeatureRolloutsDbContext(options)));
        services.AddScoped<IFeatureRolloutWriter, FeatureRolloutWriter>();
        services.TryAddEnumerable(ServiceDescriptor.Scoped<IUserPurgeGuard, FeatureTesterPurgeGuard>());
        return services;
    }
}
