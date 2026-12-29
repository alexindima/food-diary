using FoodDiary.Modules.WeeklyCheckIn.Application;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.WeeklyCheckIn.Infrastructure.Persistence;
using FoodDiary.Persistence.Abstractions;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FoodDiary.Modules.WeeklyCheckIn.Infrastructure;

public static class ModuleRegistration {
    public static IServiceCollection AddWeeklyAnalysisPersistence(this IServiceCollection services, WeeklyAnalysisOptions options) {
        services.TryAddSingleton(TimeProvider.System);
        services.AddSingleton(options);
        services.AddScoped(provider => provider.GetRequiredService<IModuleContextFactory>()
            .CreateModuleContext<WeeklyCheckInDbContext>(db => new WeeklyCheckInDbContext(db)));
        services.AddScoped<IWeeklyAnalysisStore, WeeklyAnalysisStore>();
        services.AddScoped<IAssistantReader, AssistantStore>();
        services.AddScoped<IAssistantStore, AssistantStore>();
        services.AddScoped<IWeeklyAnalysisReader, WeeklyAnalysisStore>();
        return services.AddWeeklyAnalysisPreparation();
    }
}
