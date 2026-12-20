using FoodDiary.Persistence.Abstractions;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Infrastructure.Persistence;
using Microsoft.Extensions.DependencyInjection.Extensions;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Admin.Application;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Commands.CleanupAdminMcpDrafts;
using FoodDiary.Modules.Admin.Contracts.Commands.CleanupAdminMcpDrafts;
using FoodDiary.Modules.Admin.Infrastructure.Authentication;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Admin.Infrastructure;

public static class AdminModuleRegistration {
    public static IServiceCollection AddAdminModule(this IServiceCollection services) =>
        services.AddAdminApplication().AddAdminPersistence();

    public static IServiceCollection AddAdminMcpDraftCleanup(this IServiceCollection services) {
        services.AddFoodDiaryMediator(_ => { });
        services.TryAddEnumerable(ServiceDescriptor.Transient<IRequestHandler<CleanupAdminMcpDraftsCommand, int>, CleanupAdminMcpDraftsCommandHandler>());
        return services;
    }

    public static IServiceCollection AddAdminPersistence(this IServiceCollection services) {
        services.TryAddEnumerable(ServiceDescriptor.Scoped<IUserDataPurgeParticipant, AdminUserDataPurgeParticipant>());
        services.TryAddEnumerable(ServiceDescriptor.Scoped<IUserPurgeGuard, AdminUserDataPurgeParticipant>());
        services.AddScoped<IFeatureRolloutWriter, FeatureRolloutWriter>();
        services.AddScoped(static provider => provider.GetRequiredService<IModuleContextFactory>()
            .CreateModuleContext<AdminDbContext>(static options => new AdminDbContext(options)));
        services.AddScoped<IAdminImpersonationSessionWriteRepository>(static provider => new AdminImpersonationSessionRepository(
            provider.GetRequiredService<AdminDbContext>().AdminImpersonationSessions));
        services.AddScoped<IAdminMcpOperationRepository>(static provider => new AdminMcpOperationRepository(
            provider.GetRequiredService<AdminDbContext>().AdminMcpOperations));
        services.AddScoped<IAdminMcpQaAccountRepository, AdminMcpQaAccountRepository>();
        services.AddScoped<IDiaryFeedbackReceipts, DiaryFeedbackReceipts>();
        services.AddSingleton<IAdminImpersonationHandoffService, AdminImpersonationHandoffService>();
        return services;
    }
}
