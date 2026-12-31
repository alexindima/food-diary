using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Infrastructure.Persistence.Recommendations;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Dietologist.Infrastructure.Tests;

[ExcludeFromCodeCoverage]
public sealed class ModuleRegistrationTests {
    [Fact]
    public void AddDietologistModule_RegistersEveryOwnedPersistencePort() {
        var services = new ServiceCollection();

        IServiceCollection returned = services.AddDietologistModule();

        Assert.Same(services, returned);
        AssertRegistration<DietologistInvitationRepository, DietologistInvitationRepository>(services);
        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(RecommendationRepository) && descriptor.ImplementationFactory is not null);
        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(IRecommendationCommentWriteRepository) && descriptor.ImplementationFactory is not null);
        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(IClientTaskRepository) && descriptor.ImplementationFactory is not null);
        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(IRecommendationTemplateRepository) && descriptor.ImplementationFactory is not null);
        AssertRegistration<IRecommendationBulkDispatchRepository, RecommendationBulkDispatchRepository>(services);
        Assert.DoesNotContain(services, descriptor => descriptor.ServiceType == typeof(IAttentionSignalMetricsReadService));

        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(IDietologistInvitationReadRepository));
        Assert.DoesNotContain(services, descriptor => descriptor.ServiceType == typeof(IDietologistInvitationReadModelRepository));
        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(IDietologistInvitationWriteRepository));
        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(IDietologistInvitationCreationRepository)
            && descriptor.Lifetime == ServiceLifetime.Scoped && descriptor.ImplementationFactory is not null);
        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(IRecommendationReadRepository));
        Assert.DoesNotContain(services, descriptor => descriptor.ServiceType == typeof(IRecommendationReadModelRepository));
        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(IRecommendationWriteRepository));
        Assert.DoesNotContain(services, descriptor => descriptor.ServiceType == typeof(IRecommendationCommentReadModelRepository));
        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(IClientTaskWriteRepository));
        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(IClientTaskReminderRepository)
            && descriptor.Lifetime == ServiceLifetime.Scoped && descriptor.ImplementationFactory is not null);
        Assert.DoesNotContain(services, descriptor => descriptor.ServiceType == typeof(IClientTaskReadModelRepository));
        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(IRecommendationTemplateWriteRepository));
        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(IRecommendationTemplateReadModelRepository));
        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(IRecommendationBulkDispatchLookupRepository));
        Assert.Contains(services, descriptor => descriptor.ServiceType == typeof(IRecommendationBulkDispatchWriteRepository));
    }

    [Fact]
    public void AddDietologistModule_ResolvesAggregatePortsWithoutReadModelComposition() {
        var services = new ServiceCollection();
        services.AddDietologistModule();
        services.AddScoped(_ => new DietologistDbContext(new DbContextOptionsBuilder<DietologistDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options));

        using ServiceProvider provider = services.BuildServiceProvider();
        using IServiceScope scope = provider.CreateScope();
        IServiceProvider scoped = scope.ServiceProvider;

        Assert.Same(scoped.GetRequiredService<IDietologistInvitationReadRepository>(), scoped.GetRequiredService<IDietologistInvitationCreationRepository>());
        Assert.Same(scoped.GetRequiredService<IDietologistInvitationWriteRepository>(), scoped.GetRequiredService<IDietologistInvitationCreationRepository>());
        Assert.Same(scoped.GetRequiredService<IRecommendationReadRepository>(), scoped.GetRequiredService<IRecommendationWriteRepository>());
        Assert.IsType<RecommendationCommentRepository>(scoped.GetRequiredService<IRecommendationCommentWriteRepository>());
    }

    private static void AssertRegistration<TService, TImplementation>(IServiceCollection services) =>
        Assert.Contains(services, descriptor =>
            descriptor.ServiceType == typeof(TService) && descriptor.ImplementationType == typeof(TImplementation)
            && descriptor.Lifetime == ServiceLifetime.Scoped);
}
