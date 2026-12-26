using FoodDiary.Modules.AiPromptTemplates.Application;
using FoodDiary.Modules.AiPromptTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.AiPromptTemplates.Infrastructure.Persistence;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.AiPromptTemplates.Infrastructure;

public static class AiPromptTemplatesModuleRegistration {
    public static IServiceCollection AddAiPromptTemplatesModule(this IServiceCollection services) =>
        services.AddAiPromptTemplatesApplication().AddAiPromptTemplatesPersistence();

    public static IServiceCollection AddAiPromptTemplatesPersistence(this IServiceCollection services) {
        services.AddMemoryCache();
        services.AddScoped(static provider => provider.GetRequiredService<IModuleContextFactory>()
            .CreateModuleContext<AiPromptTemplatesDbContext>(static options => new AiPromptTemplatesDbContext(options)));
        services.AddSingleton<IAiPromptProvider, AiPromptProvider>();
        services.AddScoped<AiPromptTemplateRepository>(static provider => new AiPromptTemplateRepository(
            provider.GetRequiredService<AiPromptTemplatesDbContext>().AiPromptTemplates, CreateTransactionSynchronizer(provider)));
        services.AddScoped<IAiPromptTemplateReadModelRepository>(static provider => provider.GetRequiredService<AiPromptTemplateRepository>());
        services.AddScoped<IAiPromptTemplateWriteRepository>(static provider => provider.GetRequiredService<AiPromptTemplateRepository>());
        return services;
    }

    private static Func<CancellationToken, Task> CreateTransactionSynchronizer(IServiceProvider provider) {
        IModuleTransactionCoordinator coordinator = provider.GetRequiredService<IModuleTransactionCoordinator>();
        AiPromptTemplatesDbContext owned = provider.GetRequiredService<AiPromptTemplatesDbContext>();
        return async cancellationToken => {
            if (owned.Database.IsRelational()) {
                await owned.Database.UseTransactionAsync(coordinator.CurrentTransaction, cancellationToken);
            }
        };
    }
}
