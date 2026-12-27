using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Common;
using FoodDiary.Modules.Identity.Infrastructure.Persistence.Authentication;
using FoodDiary.Modules.Identity.Infrastructure.Persistence.Users;
using FoodDiary.Persistence.Abstractions;
using FoodDiary.Modules.Identity.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.DataProtection;
using FoodDiary.Modules.Users.Contracts.Common;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Caching.Memory;
using FoodDiary.Authentication.Contracts.Options;

namespace FoodDiary.Modules.Identity.Infrastructure;

public static class IdentityModuleRegistration {
    public static IServiceCollection AddIdentityPersistence(this IServiceCollection services) {
        services.AddMemoryCache();
        services.AddScoped(provider => provider.GetRequiredService<IModuleContextFactory>()
            .CreateModuleContext<IdentityDbContext>(options => new IdentityDbContext(options)));
        services.TryAddEnumerable(ServiceDescriptor.Scoped<IUserDataPurgeParticipant, IdentityUserDataPurgeParticipant>());
        services.AddDataProtection();
        services.AddScoped<IEmailLoginCodeEligibility, EmailLoginCodeEligibility>();
        services.AddScoped<IEmailLoginCodeStore>(provider => new EmailLoginCodeStore(
            provider.GetRequiredService<IdentityDbContext>(), provider.GetRequiredService<IDataProtectionProvider>(),
            provider.GetRequiredService<TimeProvider>(), CreateTransactionSynchronizer(provider)));
        services.AddScoped<IPasskeyStore>(provider => new PasskeyStore(
            provider.GetRequiredService<IdentityDbContext>(), provider.GetRequiredService<TimeProvider>(), CreateTransactionSynchronizer(provider)));
        services.AddScoped<IPasskeyReadStore>(static provider => provider.GetRequiredService<IPasskeyStore>());
        services.AddScoped<ITelegramAssertionReplayGuard>(provider => new TelegramAssertionReplayGuard(
            provider.GetRequiredService<IdentityDbContext>(), provider.GetRequiredService<TimeProvider>(), CreateTransactionSynchronizer(provider)));
        services.AddScoped<ITelegramLoginTicketStore>(provider => new TelegramLoginTicketStore(
            provider.GetRequiredService<IdentityDbContext>(), provider.GetRequiredService<IDataProtectionProvider>(), provider.GetRequiredService<TimeProvider>(), CreateTransactionSynchronizer(provider)));
        services.AddScoped<ITelegramOperationStore>(provider => new TelegramOperationStore(
            provider.GetRequiredService<IdentityDbContext>(), provider.GetRequiredService<IDataProtectionProvider>(), provider.GetRequiredService<TimeProvider>(),
            CreateTransactionSynchronizer(provider), provider.GetRequiredService<IMemoryCache>()));
        services.AddScoped<IUserLoginEventRepository>(provider => new UserLoginEventRepository(
            provider.GetRequiredService<IdentityDbContext>().UserLoginEvents, provider.GetRequiredService<IUserLoginEventQuery>(), CreateTransactionSynchronizer(provider)));
        services.AddScoped<IUserLoginEventReadRepository>(static provider => provider.GetRequiredService<IUserLoginEventRepository>());
        services.AddScoped<IUserLoginEventWriteRepository>(static provider => provider.GetRequiredService<IUserLoginEventRepository>());
        services.AddScoped<IRefreshTokenSessionRepository>(provider => new RefreshTokenSessionRepository(
            provider.GetRequiredService<IdentityDbContext>().UserRefreshTokenSessions,
            provider.GetRequiredService<IdentityDbContext>().Database,
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<IOptions<JwtOptions>>(),
            CreateTransactionSynchronizer(provider)));
        services.AddScoped<IUserAccessTokenSessionReader, AccessTokenSessionReader>();
        services.AddScoped<IAdminSsoSessionLock>(static provider => (RefreshTokenSessionRepository)provider.GetRequiredService<IRefreshTokenSessionRepository>());
        services.AddScoped<IUserSessionRevocationService>(static provider => (RefreshTokenSessionRepository)provider.GetRequiredService<IRefreshTokenSessionRepository>());
        services.AddScoped<IRefreshTokenSessionReadModelRepository>(static provider => (RefreshTokenSessionRepository)provider.GetRequiredService<IRefreshTokenSessionRepository>());
        services.AddScoped<IRefreshTokenSessionReadRepository>(static provider => provider.GetRequiredService<IRefreshTokenSessionRepository>());
        services.AddScoped<IRefreshTokenSessionWriteRepository>(static provider => provider.GetRequiredService<IRefreshTokenSessionRepository>());
        return services;
    }

    private static Func<CancellationToken, Task> CreateTransactionSynchronizer(IServiceProvider provider) {
        IModuleTransactionCoordinator coordinator = provider.GetRequiredService<IModuleTransactionCoordinator>();
        IdentityDbContext owned = provider.GetRequiredService<IdentityDbContext>();
        return async cancellationToken => {
            if (owned.Database.IsRelational()) {
                await owned.Database.UseTransactionAsync(coordinator.CurrentTransaction, cancellationToken);
            }
        };
    }
}
