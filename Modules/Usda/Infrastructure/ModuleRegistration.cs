using FoodDiary.Persistence.Abstractions;
using FoodDiary.Modules.Usda.Application.Abstractions.Common;
using FoodDiary.Modules.Usda.Application;
using FoodDiary.Modules.Usda.Infrastructure.Persistence;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Usda.Infrastructure;

public static class ModuleRegistration {
    public static IServiceCollection AddUsdaModule(this IServiceCollection services) {
        services.AddUsdaApplication().AddUsdaReadStore();
        services.AddScoped<IUsdaFoodRepository>(static provider => provider.GetRequiredService<UsdaFoodRepository>());
        services.AddScoped<IUsdaFoodReadRepository>(static provider => provider.GetRequiredService<UsdaFoodRepository>());
        return services;
    }

    public static IServiceCollection AddWeeklyMicronutrientRead(this IServiceCollection services) =>
        services.AddWeeklyMicronutrientReader().AddUsdaReadStore();

    private static IServiceCollection AddUsdaReadStore(this IServiceCollection services) {
        services.AddScoped(static provider => provider.GetRequiredService<IModuleContextFactory>()
            .CreateModuleContext<UsdaDbContext>(static options => new UsdaDbContext(options)));
        services.AddScoped(static provider => {
            UsdaDbContext context = provider.GetRequiredService<UsdaDbContext>();
            return new UsdaFoodRepository(context.UsdaFoods, context.UsdaFoodNutrients,
                context.UsdaFoodPortions, context.DailyReferenceValues);
        });
        services.AddScoped<IUsdaFoodReadModelRepository>(static provider => provider.GetRequiredService<UsdaFoodRepository>());
        return services;
    }
}
