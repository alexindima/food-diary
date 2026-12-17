using FoodDiary.Modules.Billing.Application;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Infrastructure.Persistence;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Billing.Infrastructure;

public static class ModuleRegistration {
    public static IServiceCollection AddBillingModule(this IServiceCollection services) {
        services.AddBillingApplication();
        services.AddScoped(provider => provider.GetRequiredService<IModuleContextFactory>()
            .CreateModuleContext<BillingDbContext>(options => new BillingDbContext(options)));
        services.AddScoped<BillingSubscriptionRepository>(static provider =>
            new BillingSubscriptionRepository(provider.GetRequiredService<BillingDbContext>().BillingSubscriptions,
                provider.GetRequiredService<BillingDbContext>().BillingPayments,
                CreateTransactionSynchronizer(provider)));
        services.AddScoped<IBillingSubscriptionReadModelRepository>(static provider => provider.GetRequiredService<BillingSubscriptionRepository>());
        services.AddScoped<IStarsRefundRecoveryReadRepository>(static provider => provider.GetRequiredService<BillingSubscriptionRepository>());
        services.AddScoped<IBillingSettlementReadRepository>(static provider => provider.GetRequiredService<BillingSubscriptionRepository>());
        services.AddScoped<IBillingSubscriptionWriteRepository>(static provider => provider.GetRequiredService<BillingSubscriptionRepository>());
        services.AddScoped<BillingPaymentRepository>(static provider =>
            new BillingPaymentRepository(provider.GetRequiredService<BillingDbContext>().BillingPayments,
                CreateTransactionSynchronizer(provider)));
        services.AddScoped<IBillingPaymentReadRepository>(static provider => provider.GetRequiredService<BillingPaymentRepository>());
        services.AddScoped<IBillingPaymentWriteRepository>(static provider => provider.GetRequiredService<BillingPaymentRepository>());
        services.AddScoped<BillingWebhookEventRepository>(static provider => {
            BillingDbContext owned = provider.GetRequiredService<BillingDbContext>();
            return new BillingWebhookEventRepository(owned.BillingWebhookEvents,
                provider.GetService<TimeProvider>(), CreateTransactionSynchronizer(provider),
                () => owned.Database.CurrentTransaction is not null);
        });
        services.AddScoped<IBillingWebhookEventReadRepository>(static provider => provider.GetRequiredService<BillingWebhookEventRepository>());
        services.AddScoped<IBillingWebhookEventWriteRepository>(static provider => provider.GetRequiredService<BillingWebhookEventRepository>());
        services.AddScoped<IBillingCancellationRepository>(static provider =>
            new BillingCancellationRepository(provider.GetRequiredService<BillingDbContext>().BillingCancellations, CreateTransactionSynchronizer(provider),
                provider.GetRequiredService<TimeProvider>()));
        services.AddScoped<IBillingTransactionRunner, EfBillingTransactionRunner>();
        services.AddScoped<IBillingTransactionLock, EfBillingTransactionRunner>();
        services.AddScoped<IBillingCheckoutLock, PostgresBillingCheckoutLock>();
        return services;
    }

    private static Func<CancellationToken, Task> CreateTransactionSynchronizer(IServiceProvider provider) {
        IModuleTransactionCoordinator coordinator = provider.GetRequiredService<IModuleTransactionCoordinator>();
        BillingDbContext owned = provider.GetRequiredService<BillingDbContext>();
        return async cancellationToken => {
            if (owned.Database.IsRelational()) {
                await owned.Database.UseTransactionAsync(coordinator.CurrentTransaction, cancellationToken);
            }
        };
    }
}
