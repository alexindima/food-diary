using FoodDiary.Modules.EmailTemplates.Application;
using FoodDiary.Modules.EmailTemplates.Application.Abstractions.Common;
using FoodDiary.Modules.EmailTemplates.Infrastructure.Persistence;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.EmailTemplates.Infrastructure;

public static class EmailTemplatesModuleRegistration {
    public static IServiceCollection AddEmailTemplatesModule(this IServiceCollection services) =>
        services.AddEmailTemplatesApplication().AddEmailTemplatesPersistence();

    public static IServiceCollection AddEmailTemplatesPersistence(this IServiceCollection services) {
        services.AddMemoryCache();
        services.AddScoped(static provider => provider.GetRequiredService<IModuleContextFactory>()
            .CreateModuleContext<EmailTemplatesDbContext>(static options => new EmailTemplatesDbContext(options)));
        services.AddSingleton<IEmailTemplateProvider, EmailTemplateProvider>();
        services.AddScoped<IEmailTemplateRepository>(static provider =>
            new EmailTemplateRepository(provider.GetRequiredService<EmailTemplatesDbContext>().EmailTemplates, CreateTransactionSynchronizer(provider)));
        services.AddScoped<IEmailTemplateReadRepository>(static provider => provider.GetRequiredService<IEmailTemplateRepository>());
        services.AddScoped<IEmailTemplateReadModelRepository>(static provider => provider.GetRequiredService<IEmailTemplateRepository>());
        services.AddScoped<IEmailTemplateWriteRepository>(static provider => provider.GetRequiredService<IEmailTemplateRepository>());
        return services;
    }

    private static Func<CancellationToken, Task> CreateTransactionSynchronizer(IServiceProvider provider) {
        IModuleTransactionCoordinator coordinator = provider.GetRequiredService<IModuleTransactionCoordinator>();
        EmailTemplatesDbContext owned = provider.GetRequiredService<EmailTemplatesDbContext>();
        return async cancellationToken => {
            if (owned.Database.IsRelational()) {
                await owned.Database.UseTransactionAsync(coordinator.CurrentTransaction, cancellationToken);
            }
        };
    }
}
