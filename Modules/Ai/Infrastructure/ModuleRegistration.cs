using FoodDiary.Modules.Ai.Application;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;
using System.Diagnostics.CodeAnalysis;
using FoodDiary.Persistence.Abstractions;
using FoodDiary.Modules.Ai.Infrastructure.Persistence;
using Microsoft.Extensions.DependencyInjection.Extensions;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Ai.Infrastructure;

public static class ModuleRegistration {
    [ExcludeFromCodeCoverage]
    public static IServiceCollection AddAiPersistence(this IServiceCollection services) {
        services.AddScoped(provider => provider.GetRequiredService<IModuleContextFactory>()
            .CreateModuleContext<AiDbContext>(options => new AiDbContext(options)));
        services.AddScoped(provider => provider.GetRequiredService<IIndependentModuleContextOptionsFactory>()
            .CreateOptions<AiDbContext>());
        services.TryAddEnumerable(ServiceDescriptor.Scoped<IUserDataPurgeParticipant, AiUserDataPurgeParticipant>());
        services.AddSingleton<IAiPromptPreviewRenderer, AiPromptPreviewRenderer>();
        services.AddScoped<AiQuotaRepository>();
        services.AddScoped<IAiQuotaRepository>(provider => provider.GetRequiredService<AiQuotaRepository>());
        services.AddScoped<IAiQuotaReleaseReader>(provider => provider.GetRequiredService<AiQuotaRepository>());
        services.AddScoped<IAiQuotaBalanceQuery, AiQuotaBalanceQuery>();
        services.AddScoped<FoodRecognitionJobStore>();
        services.AddScoped<IFoodRecognitionJobStore>(provider => provider.GetRequiredService<FoodRecognitionJobStore>());
        services.AddScoped<IFoodRecognitionJobReader>(provider => provider.GetRequiredService<FoodRecognitionJobStore>());

        return services;
    }

    public static IServiceCollection AddAiModule(this IServiceCollection services) {
        DependencyInjection.AddAiApplication(services);
        return services.AddAiPersistence();
    }
}
